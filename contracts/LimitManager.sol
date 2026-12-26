// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

import {Signatures} from "./Signatures.sol";
import {TestNetworksOnly} from "./TestNetworksOnly.sol";

interface IAccount {
    function executeFromExecutor(bytes32 mode, bytes calldata execution) external returns (bytes[] memory);
    function isValidSignature(bytes32 digest, bytes calldata signature) external view returns (bytes4);
}

/// @title The limit manager
/// @notice An agent can only make the payments it has a permission for. Each
/// permission says which token, to whom, how much and how often. The owner
/// signs them all once, off the chain, and can revoke any of them at any time.
/// The agent redeems them as in ERC-7710, or signs an order that somebody else
/// brings, so that it needs no ether of its own.
contract LimitManager is TestNetworksOnly {
    struct Permission {
        address token; // zero for ether
        bytes32 payees; // who can be paid. The owner signs the whole `address[]`; here it is only its hash
        bool anyone; // pays any address. It has to be said: an empty list pays nobody
        uint128 limit; // the most in one period
        uint128 perPayment; // the most in one payment
        uint128 approvalAfter; // once this much has gone in a period, the rest waits for the owner
        uint40 period; // in seconds, zero for one period that lasts for ever
        uint40 start;
        uint40 end; // no payments from this moment on
    }

    struct Policy {
        address account; // whose money
        address agent; // who can spend it
        address guardian; // who else can stop it, and do nothing else. Zero is nobody
        Permission[] permissions;
        uint256 epoch; // has to be the account's current one. It only goes up, by steps that nobody knows before
        uint256 salt;
    }

    struct Spent {
        uint128 amount;
        uint128 window; // the period it was spent in, counting from 1
    }

    bytes32 private constant PERMISSION = keccak256("Permission(address token,address[] payees,bool anyone,uint128 limit,uint128 perPayment,uint128 approvalAfter,uint40 period,uint40 start,uint40 end)");
    bytes32 private constant POLICY = keccak256("Policy(address account,address agent,address guardian,Permission[] permissions,uint256 epoch,uint256 salt)Permission(address token,address[] payees,bool anyone,uint128 limit,uint128 perPayment,uint128 approvalAfter,uint40 period,uint40 start,uint40 end)");
    bytes32 private constant ORDER = keccak256("Order(bytes32 policy,uint256 permission,address payee,uint256 amount,address redeemer,uint256 until,uint256 nonce)");
    bytes32 private constant STOP = keccak256("Stop(bytes32 policy)");
    bytes32 private constant DOMAIN = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant NO_LIST = keccak256("");
    uint256 public constant MAX_PERMISSIONS = 8;

    /// Every policy signed for an earlier epoch of the account is void.
    mapping(address account => uint256) public epochs;

    /// Policies stopped for good, by their guardian or by their owner.
    mapping(address account => mapping(bytes32 policy => bool)) public stopped;
    /// Which permissions of a policy are revoked, one bit each. Only the account itself can write here.
    mapping(address account => mapping(bytes32 policy => uint256)) public revoked;
    mapping(address account => mapping(bytes32 policy => mapping(uint256 index => Spent))) public spent;
    /// Until when a payment is approved. It is used up by the payment.
    mapping(address account => mapping(bytes32 payment => uint256 until)) public approvals;
    /// Orders of the agent that were already paid.
    mapping(address account => mapping(bytes32 order => bool)) public used;

    event Paid(address indexed account, bytes32 indexed policy, uint256 index, address token, address payee, uint256 amount);
    event Revoked(address indexed account, bytes32 indexed policy, uint256 which);
    event Restored(address indexed account, bytes32 indexed policy, uint256 which);
    event Stopped(address indexed account, bytes32 indexed policy, address by);
    event EverythingRevoked(address indexed account, uint256 epoch);
    event PaymentApproved(address indexed account, bytes32 indexed policy, uint256 index, address payee, uint256 amount, uint256 until);

    error NotTheAgent();
    error NotTheGuardian();
    error NotSigned();
    error NoSuchPermission();
    error PolicyRevoked();
    error PolicyStopped();
    error PermissionRevoked();
    error OutsideDates();
    error UnsupportedCall();
    error WrongToken();
    error NothingToPay();
    error PayeeNotAllowed(address payee);
    error AbovePaymentCap(uint256 amount, uint256 cap);
    error AbovePeriodLimit(uint256 amount, uint256 left);
    error ApprovalRequired(uint256 amount, uint256 left);
    error OrderNotForYou();
    error OrderExpired();
    error OrderUsed();
    error PaymentFailed();

    // The agent -------------------------------------------------------------

    /// @notice ERC-7710. Each context is (Policy, the owner's signature, index of the permission,
    /// the list of payees of that permission, order). The order is empty when the agent itself calls.
    function redeemDelegations(bytes[] calldata contexts, bytes32[] calldata modes, bytes[] calldata executions) external {
        if (contexts.length != modes.length || contexts.length != executions.length) revert UnsupportedCall();
        for (uint256 i; i < contexts.length; i++) {
            if (modes[i] != 0) revert UnsupportedCall(); // one plain call, nothing else
            _pay(contexts[i], executions[i]);
        }
    }

    function _pay(bytes calldata context, bytes calldata execution) private {
        (Policy memory policy, bytes memory signature, uint256 index, address[] memory payees, bytes memory order) = abi.decode(context, (Policy, bytes, uint256, address[], bytes));
        if (index >= policy.permissions.length || policy.permissions.length > MAX_PERMISSIONS) revert NoSuchPermission();
        if (policy.epoch != epochs[policy.account]) revert PolicyRevoked();
        bytes32 digest = digestOf(policy);
        if (stopped[policy.account][digest]) revert PolicyStopped();
        if (revoked[policy.account][digest] & (1 << index) != 0) revert PermissionRevoked();
        if (IAccount(policy.account).isValidSignature(digest, signature) != IAccount.isValidSignature.selector) revert NotSigned();

        Permission memory t = policy.permissions[index];
        if (block.timestamp < t.start || block.timestamp >= t.end) revert OutsideDates();
        (address payee, uint256 amount) = _payment(t.token, execution);
        _fromTheAgent(policy, digest, index, payee, amount, order);
        if (amount == 0) revert NothingToPay(); // or it could fill the history with addresses that look like others
        if (!_allowed(t, payees, payee)) revert PayeeNotAllowed(payee);
        if (amount > t.perPayment) revert AbovePaymentCap(amount, t.perPayment);

        Spent storage s = spent[policy.account][digest][index];
        uint256 window = _window(t);
        uint256 before = s.window == window ? s.amount : 0;
        if (before + amount > t.limit) revert AbovePeriodLimit(amount, t.limit - before);
        if (before + amount > t.approvalAfter) { // counted together, so small payments cannot slip past it
            bytes32 payment = keccak256(abi.encode(digest, index, payee, amount));
            if (block.timestamp >= approvals[policy.account][payment]) revert ApprovalRequired(amount, t.approvalAfter > before ? t.approvalAfter - before : 0);
            delete approvals[policy.account][payment];
        }
        (s.amount, s.window) = (uint128(before + amount), uint128(window));

        emit Paid(policy.account, digest, index, t.token, payee, amount);
        bytes[] memory out = IAccount(policy.account).executeFromExecutor(0, execution);
        if (t.token != address(0) && (t.token.code.length == 0 || (out[0].length != 0 && !abi.decode(out[0], (bool))))) revert PaymentFailed();
    }

    /// Either the agent is calling, or it signed an order for exactly this payment, good once and for a short while.
    function _fromTheAgent(Policy memory policy, bytes32 digest, uint256 index, address payee, uint256 amount, bytes memory order) private {
        if (order.length == 0) {
            if (msg.sender != policy.agent) revert NotTheAgent();
            return;
        }
        (address redeemer, uint256 until, uint256 nonce, bytes memory signature) = abi.decode(order, (address, uint256, uint256, bytes));
        if (redeemer != address(0) && redeemer != msg.sender) revert OrderNotForYou();
        if (block.timestamp >= until) revert OrderExpired();
        bytes32 id = _typed(keccak256(abi.encode(ORDER, digest, index, payee, amount, redeemer, until, nonce)));
        address signer = Signatures.signerOf(id, signature);
        if (signer == address(0) || signer != policy.agent) revert NotTheAgent();
        if (used[policy.account][id]) revert OrderUsed();
        used[policy.account][id] = true;
    }

    /// Only two shapes get through: ether with no message, and `transfer` on the permission's own token.
    function _payment(address token, bytes calldata execution) private pure returns (address payee, uint256 amount) {
        if (execution.length < 52) revert UnsupportedCall();
        address target = address(bytes20(execution[:20]));
        uint256 value = uint256(bytes32(execution[20:52]));
        if (token == address(0)) {
            if (execution.length != 52) revert UnsupportedCall();
            return (target, value);
        }
        if (target != token) revert WrongToken();
        if (value != 0 || execution.length != 120 || bytes4(execution[52:56]) != 0xa9059cbb) revert UnsupportedCall();
        return (address(uint160(uint256(bytes32(execution[56:88])))), uint256(bytes32(execution[88:120])));
    }

    // The owner, through the account ----------------------------------------

    /// @notice Revokes permissions: bit 0 is the first one.
    function revoke(bytes32 policy, uint256 which) external {
        revoked[msg.sender][policy] |= which;
        emit Revoked(msg.sender, policy, which);
    }

    /// @notice Restores revoked permissions. What was already spent still counts.
    function restore(bytes32 policy, uint256 which) external {
        revoked[msg.sender][policy] &= ~which;
        emit Restored(msg.sender, policy, which);
    }

    /// @notice Ends every policy the account ever signed, without having to know which. How far the epoch
    /// moves is not known before the block: if it only moved by one, a policy signed by mistake for the
    /// next epoch would sleep until the owner revokes everything, and start then.
    function revokeAll() external {
        uint256 step = 1 + uint64(uint256(keccak256(abi.encode(blockhash(block.number - 1), block.prevrandao, block.timestamp, msg.sender))));
        emit EverythingRevoked(msg.sender, epochs[msg.sender] += step);
    }

    /// @notice Lets one payment above the approval threshold through, once, before `until`.
    /// The period limit still counts.
    function approve(bytes32 policy, uint256 index, address payee, uint256 amount, uint256 until) external {
        approvals[msg.sender][keccak256(abi.encode(policy, index, payee, amount))] = until;
        emit PaymentApproved(msg.sender, policy, index, payee, amount, until);
    }

    // The guardian ----------------------------------------------------------

    /// @notice Stops a policy for good. The guardian can call it, or sign `Stop(bytes32 policy)` for free
    /// and let anybody bring it here. So can the owner. There is no way back, only a new policy, so an
    /// old signature that turns up again changes nothing.
    function stop(Policy calldata policy, bytes calldata signature) external {
        bytes32 digest = digestOf(policy);
        if (msg.sender != policy.guardian) {
            bytes32 order = _typed(keccak256(abi.encode(STOP, digest)));
            address signer = Signatures.signerOf(order, signature);
            if ((signer == address(0) || signer != policy.guardian) && IAccount(policy.account).isValidSignature(order, signature) != IAccount.isValidSignature.selector) revert NotTheGuardian();
        }
        stopped[policy.account][digest] = true;
        emit Stopped(policy.account, digest, msg.sender);
    }

    // Anyone ----------------------------------------------------------------

    /// @notice The most that can still leave through a permission before `until`,
    /// if the agent does its worst and the owner does nothing. The balance of
    /// the account can only make it less. Approvals not used yet come on top.
    function maxLoss(Policy calldata policy, uint256 index, uint256 until) external view returns (uint256) {
        bytes32 digest = digestOf(policy);
        Permission memory t = policy.permissions[index];
        if (policy.epoch != epochs[policy.account] || stopped[policy.account][digest] || revoked[policy.account][digest] & (1 << index) != 0) return 0;
        uint256 per = t.approvalAfter < t.limit ? t.approvalAfter : t.limit;
        if (t.perPayment == 0) return 0;
        uint256 from = block.timestamp > t.start ? block.timestamp : t.start;
        if (until > t.end) until = t.end;
        if (until <= from) return 0;
        Spent memory s = spent[policy.account][digest][index];
        uint256 first = t.period == 0 ? 1 : (from - t.start) / t.period + 1;
        uint256 last = t.period == 0 ? 1 : (until - 1 - t.start) / t.period + 1;
        uint256 gone = s.window == first ? s.amount : 0;
        return per * (last - first) + (per > gone ? per - gone : 0);
    }

    /// @notice What the owner signs, as in EIP-712.
    function digestOf(Policy memory policy) public view returns (bytes32) {
        bytes32[] memory hashes = new bytes32[](policy.permissions.length);
        for (uint256 i; i < hashes.length; i++) hashes[i] = keccak256(abi.encode(PERMISSION, policy.permissions[i]));
        return _typed(keccak256(abi.encode(POLICY, policy.account, policy.agent, policy.guardian, keccak256(abi.encodePacked(hashes)), policy.epoch, policy.salt)));
    }

    function _typed(bytes32 message) private view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(DOMAIN, keccak256("Taut"), keccak256("1"), block.chainid, address(this)));
        return keccak256(abi.encodePacked(hex"1901", domain, message));
    }

    function _window(Permission memory t) private view returns (uint256) {
        return t.period == 0 ? 1 : (block.timestamp - t.start) / t.period + 1;
    }

    /// The agent brings the list. It only counts if it is the one that was signed.
    function _allowed(Permission memory t, address[] memory payees, address payee) private pure returns (bool) {
        if (t.anyone) return t.payees == NO_LIST; // a list and "anyone" at once would mislead whoever signs it
        if (keccak256(abi.encodePacked(payees)) != t.payees) return false;
        for (uint256 i; i < payees.length; i++) if (payees[i] == payee) return true;
        return false;
    }
}
