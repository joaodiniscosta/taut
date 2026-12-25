// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {TestNetworksOnly} from "./TestNetworksOnly.sol";

interface IAccount {
    function executeFromExecutor(bytes32 mode, bytes calldata execution) external returns (bytes[] memory);
    function isValidSignature(bytes32 digest, bytes calldata signature) external view returns (bytes4);
}

/// @title The limit manager
/// @notice An agent can only make the payments it has a permission for. Each
/// permission says which token, to whom, how much and how often. The owner
/// signs them all once, off the chain, and can revoke any of them at any time.
/// The agent redeems them as in ERC-7710.
contract LimitManager is TestNetworksOnly {
    struct Permission {
        address token; // zero for ether
        bytes32 payees; // Merkle root of who can be paid, or ANYONE. Zero is nobody
        uint128 limit; // the most in one period
        uint128 perPayment; // the most in one payment
        uint128 approvalAfter; // once this much has gone in a period, the rest waits for the owner
        uint40 period; // in seconds, zero for one period that lasts for ever
        uint40 start;
        uint40 end; // no payments from this moment on
    }

    struct Grant {
        address account; // whose money
        address agent; // who can spend it
        Permission[] permissions;
        uint256 epoch; // has to be the account's current one
        uint256 salt;
    }

    struct Spent {
        uint128 amount;
        uint128 window; // the period it was spent in, counting from 1
    }

    bytes32 private constant PERMISSION = keccak256("Permission(address token,bytes32 payees,uint128 limit,uint128 perPayment,uint128 approvalAfter,uint40 period,uint40 start,uint40 end)");
    bytes32 private constant GRANT = keccak256("Grant(address account,address agent,Permission[] permissions,uint256 epoch,uint256 salt)Permission(address token,bytes32 payees,uint128 limit,uint128 perPayment,uint128 approvalAfter,uint40 period,uint40 start,uint40 end)");
    bytes32 private constant DOMAIN = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    uint256 public constant MAX_PERMISSIONS = 8;
    bytes32 public constant ANYONE = bytes32(type(uint256).max);

    /// Every grant signed for an earlier epoch of the account is void.
    mapping(address account => uint256) public epochs;

    /// Which permissions of a grant are revoked, one bit each. Only the account itself can write here.
    mapping(address account => mapping(bytes32 grant => uint256)) public revoked;
    mapping(address account => mapping(bytes32 grant => mapping(uint256 index => Spent))) public spent;
    /// Until when a payment is approved. It is used up by the payment.
    mapping(address account => mapping(bytes32 payment => uint256 until)) public approvals;

    event Paid(address indexed account, bytes32 indexed grant, uint256 index, address token, address payee, uint256 amount);
    event Revoked(address indexed account, bytes32 indexed grant, uint256 which);
    event Restored(address indexed account, bytes32 indexed grant, uint256 which);
    event EverythingRevoked(address indexed account, uint256 epoch);
    event PaymentApproved(address indexed account, bytes32 indexed grant, uint256 index, address payee, uint256 amount, uint256 until);

    error NotTheAgent();
    error NotSigned();
    error NoSuchPermission();
    error PolicyRevoked();
    error PermissionRevoked();
    error OutsideDates();
    error UnsupportedCall();
    error WrongToken();
    error NothingToPay();
    error PayeeNotAllowed(address payee);
    error AbovePaymentCap(uint256 amount, uint256 cap);
    error AbovePeriodLimit(uint256 amount, uint256 left);
    error ApprovalRequired(uint256 amount, uint256 left);
    error PaymentFailed();

    // The agent -------------------------------------------------------------

    /// @notice ERC-7710. Each context is (Grant, signature, index of the permission, Merkle proof of the payee).
    function redeemDelegations(bytes[] calldata contexts, bytes32[] calldata modes, bytes[] calldata executions) external {
        if (contexts.length != modes.length || contexts.length != executions.length) revert UnsupportedCall();
        for (uint256 i; i < contexts.length; i++) {
            if (modes[i] != 0) revert UnsupportedCall(); // one plain call, nothing else
            _pay(contexts[i], executions[i]);
        }
    }

    function _pay(bytes calldata context, bytes calldata execution) private {
        (Grant memory grant, bytes memory signature, uint256 index, bytes32[] memory proof) = abi.decode(context, (Grant, bytes, uint256, bytes32[]));
        if (msg.sender != grant.agent) revert NotTheAgent();
        if (index >= grant.permissions.length || grant.permissions.length > MAX_PERMISSIONS) revert NoSuchPermission();
        if (grant.epoch != epochs[grant.account]) revert PolicyRevoked();
        bytes32 digest = digestOf(grant);
        if (revoked[grant.account][digest] & (1 << index) != 0) revert PermissionRevoked();
        if (IAccount(grant.account).isValidSignature(digest, signature) != IAccount.isValidSignature.selector) revert NotSigned();

        Permission memory t = grant.permissions[index];
        if (block.timestamp < t.start || block.timestamp >= t.end) revert OutsideDates();
        (address payee, uint256 amount) = _payment(t.token, execution);
        if (amount == 0) revert NothingToPay(); // or it could fill the history with addresses that look like others
        if (t.payees != ANYONE && !_among(t.payees, payee, proof)) revert PayeeNotAllowed(payee);
        if (amount > t.perPayment) revert AbovePaymentCap(amount, t.perPayment);

        Spent storage s = spent[grant.account][digest][index];
        uint256 window = _window(t);
        uint256 before = s.window == window ? s.amount : 0;
        if (before + amount > t.limit) revert AbovePeriodLimit(amount, t.limit - before);
        if (before + amount > t.approvalAfter) { // counted together, so small payments cannot slip past it
            bytes32 payment = keccak256(abi.encode(digest, index, payee, amount));
            if (block.timestamp >= approvals[grant.account][payment]) revert ApprovalRequired(amount, t.approvalAfter > before ? t.approvalAfter - before : 0);
            delete approvals[grant.account][payment];
        }
        (s.amount, s.window) = (uint128(before + amount), uint128(window));

        emit Paid(grant.account, digest, index, t.token, payee, amount);
        bytes[] memory out = IAccount(grant.account).executeFromExecutor(0, execution);
        if (t.token != address(0) && (t.token.code.length == 0 || (out[0].length != 0 && !abi.decode(out[0], (bool))))) revert PaymentFailed();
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
    function revoke(bytes32 grant, uint256 which) external {
        revoked[msg.sender][grant] |= which;
        emit Revoked(msg.sender, grant, which);
    }

    /// @notice Restores revoked permissions. What was already spent still counts.
    function restore(bytes32 grant, uint256 which) external {
        revoked[msg.sender][grant] &= ~which;
        emit Restored(msg.sender, grant, which);
    }

    /// @notice Ends every policy the account ever signed, without having to know which.
    function revokeAll() external {
        emit EverythingRevoked(msg.sender, ++epochs[msg.sender]);
    }

    /// @notice Lets one payment above the approval threshold through, once, before `until`.
    /// The period limit still counts.
    function approve(bytes32 grant, uint256 index, address payee, uint256 amount, uint256 until) external {
        approvals[msg.sender][keccak256(abi.encode(grant, index, payee, amount))] = until;
        emit PaymentApproved(msg.sender, grant, index, payee, amount, until);
    }

    // Anyone ----------------------------------------------------------------

    /// @notice The most that can still leave through a permission before `until`,
    /// if the agent does its worst and the owner does nothing. The balance of
    /// the account can only make it less. Approvals not used yet come on top.
    function maxLoss(Grant calldata grant, uint256 index, uint256 until) external view returns (uint256) {
        bytes32 digest = digestOf(grant);
        Permission memory t = grant.permissions[index];
        if (grant.epoch != epochs[grant.account] || revoked[grant.account][digest] & (1 << index) != 0) return 0;
        uint256 per = t.approvalAfter < t.limit ? t.approvalAfter : t.limit;
        if (t.perPayment == 0) return 0;
        uint256 from = block.timestamp > t.start ? block.timestamp : t.start;
        if (until > t.end) until = t.end;
        if (until <= from) return 0;
        Spent memory s = spent[grant.account][digest][index];
        uint256 first = t.period == 0 ? 1 : (from - t.start) / t.period + 1;
        uint256 last = t.period == 0 ? 1 : (until - 1 - t.start) / t.period + 1;
        uint256 gone = s.window == first ? s.amount : 0;
        return per * (last - first) + (per > gone ? per - gone : 0);
    }

    function digestOf(Grant memory grant) public view returns (bytes32) {
        bytes32[] memory hashes = new bytes32[](grant.permissions.length);
        for (uint256 i; i < hashes.length; i++) hashes[i] = keccak256(abi.encode(PERMISSION, grant.permissions[i]));
        bytes32 inner = keccak256(abi.encode(GRANT, grant.account, grant.agent, keccak256(abi.encodePacked(hashes)), grant.epoch, grant.salt));
        bytes32 domain = keccak256(abi.encode(DOMAIN, keccak256("LimitManager"), keccak256("1"), block.chainid, address(this)));
        return keccak256(abi.encodePacked(hex"1901", domain, inner));
    }

    function _window(Permission memory t) private view returns (uint256) {
        return t.period == 0 ? 1 : (block.timestamp - t.start) / t.period + 1;
    }

    function _among(bytes32 root, address payee, bytes32[] memory proof) private pure returns (bool) {
        bytes32 node = keccak256(bytes.concat(keccak256(abi.encode(payee))));
        for (uint256 i; i < proof.length; i++) {
            bytes32 other = proof[i];
            node = node < other ? keccak256(abi.encodePacked(node, other)) : keccak256(abi.encodePacked(other, node));
        }
        return node == root;
    }
}
