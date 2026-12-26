// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

import {Account} from "../../contracts/Account.sol";
import {LimitManager} from "../../contracts/LimitManager.sol";
import {Vm} from "./Base.sol";

/// Not tests: proofs. Halmos runs the compiled contracts with unknowns in the
/// place of values, and looks for any values at all that break an assert. It
/// covers every limit, cap, threshold, period, date, amount and caller at once.
/// Run them with `npm run prove`. Foundry skips them, since they begin with `check_`.
///
/// Together they are an induction. Take `left` as what maxLoss says for a moment
/// in the future. A payment takes from `left` at least what it pays (P1), the
/// passing of time never adds to it (P2), and nobody but the account can
/// change anything else that it depends on (P3, P4). So everything the agent ever
/// gets out without an approval is at most what `left` was at the beginning.

/// The limit manager, with a history of our choosing.
contract AnyHistory is LimitManager {
    function wrote(address account, bytes32 policy, uint128 amount, uint128 window) external { spent[account][policy][0] = Spent(amount, window); }
    function approvedIs(address account, bytes32 policy, address payee, uint256 amount, uint256 until) external { approvals[account][keccak256(abi.encode(policy, uint256(0), payee, amount))] = until; }
}

/// An account that agrees to every signature and does whatever the manager says. With it, no check can be left to somebody else.
contract Agreeable {
    uint256 public calls;
    address public token;
    address public payee;
    uint256 public amount;

    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) { return this.isValidSignature.selector; }

    function executeFromExecutor(bytes32, bytes calldata execution) external returns (bytes[] memory out) {
        calls++;
        token = address(bytes20(execution[:20]));
        payee = address(uint160(uint256(bytes32(execution[56:88]))));
        amount = uint256(bytes32(execution[88:120]));
        out = new bytes[](1);
        out[0] = abi.encode(true);
    }
}

contract Coin { function nothing() external {} }

contract ProofsTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant AGENT = address(0xA6E47);
    address private constant SUPPLIER = address(0x5011);
    AnyHistory private manager;
    Agreeable private vault;
    address private coin;

    function setUp() public {
        vm.chainId(31337);
        manager = new AnyHistory();
        vault = new Agreeable();
        coin = address(new Coin());
    }

    struct Terms { uint128 limit; uint128 perPayment; uint128 approvalAfter; uint40 period; uint40 start; uint40 end; }

    function policyOf(Terms memory t, bool anyone) private view returns (LimitManager.Policy memory p) {
        address[] memory list = new address[](1);
        list[0] = SUPPLIER;
        p.account = address(vault);
        p.agent = AGENT;
        p.permissions = new LimitManager.Permission[](1);
        p.permissions[0] = LimitManager.Permission(coin, anyone ? keccak256("") : keccak256(abi.encodePacked(list)), anyone, t.limit, t.perPayment, t.approvalAfter, t.period, t.start, t.end);
    }

    function redeem(address caller, LimitManager.Policy memory p, bool anyone, address payee, uint256 amount) private returns (bool ok) {
        address[] memory list = new address[](anyone ? 0 : 1);
        if (!anyone) list[0] = SUPPLIER;
        bytes[] memory contexts = new bytes[](1);
        contexts[0] = abi.encode(p, new bytes(65), uint256(0), list, bytes(""));
        bytes[] memory executions = new bytes[](1);
        executions[0] = abi.encodePacked(coin, uint256(0), bytes4(0xa9059cbb), abi.encode(payee, amount));
        vm.prank(caller);
        (ok,) = address(manager).call(abi.encodeCall(LimitManager.redeemDelegations, (contexts, new bytes32[](1), executions)));
    }

    /// P0. A payment that goes through was asked by the agent, inside the dates, to somebody allowed, within the
    /// cap and the limit, and above the threshold only with an approval, which it uses up. Exactly that money moves.
    /// @custom:halmos --solver yices
    function check_P0_whatIsPaidWasAllowed(Terms memory t, bool anyone, uint128 gone, uint128 window, uint40 time, address caller, address payee, uint256 amount, uint256 approvedUntil) public {
        vm.warp(time);
        LimitManager.Policy memory p = policyOf(t, anyone);
        bytes32 digest = manager.digestOf(p);
        manager.wrote(address(vault), digest, gone, window);
        manager.approvedIs(address(vault), digest, payee, amount, approvedUntil);
        if (!redeem(caller, p, anyone, payee, amount)) return;

        assert(caller == AGENT);
        assert(time >= t.start && time < t.end);
        assert(anyone || payee == SUPPLIER);
        assert(amount > 0 && amount <= t.perPayment);
        assert(vault.calls() == 1 && vault.token() == coin && vault.payee() == payee && vault.amount() == amount);
        (uint128 now_, uint128 in_) = manager.spent(address(vault), digest, 0);
        uint256 before = window == in_ ? gone : 0;
        assert(now_ == before + amount && now_ <= t.limit);
        if (now_ > t.approvalAfter) assert(approvedUntil > time && manager.approvals(address(vault), keccak256(abi.encode(digest, uint256(0), payee, amount))) == 0);
    }

    /// P1. What a payment takes, the number loses, unless the owner approved it.
    /// @custom:halmos --solver cvc5-int
    function check_P1_aPaymentComesOutOfTheNumber(Terms memory t, uint128 gone, uint128 window, uint40 time, uint256 amount, uint256 until) public {
        vm.warp(time);
        LimitManager.Policy memory p = policyOf(t, true);
        bytes32 digest = manager.digestOf(p);
        manager.wrote(address(vault), digest, gone, window);
        uint256 left = manager.maxLoss(p, 0, until);
        if (until <= time || !redeem(AGENT, p, true, SUPPLIER, amount)) return;
        assert(manager.maxLoss(p, 0, until) + amount <= left);
    }

    /// Two facts about numbers that solvers do not see by themselves. Each one is proved
    /// alone, for all values, and only then taken for granted in P2.
    /// @custom:halmos --solver cvc5-int
    function check_L1_laterIsNotAnEarlierPeriod(uint40 a, uint40 b, uint40 period) public pure {
        vm.assume(period > 0 && a <= b);
        assert(uint256(a) / period <= uint256(b) / period);
    }
    /// @custom:halmos --solver cvc5-int
    function check_L2_oneMorePeriodIsOneMoreLimit(uint128 per, uint40 fewer, uint40 extra) public pure {
        unchecked { // 128 and 41 bits: far from 256
            uint256 more = uint256(fewer) + 1 + extra;
            assert(uint256(per) * fewer + per <= uint256(per) * more);
        }
    }

    /// P2. The passing of time never adds to the number.
    /// @custom:halmos --solver cvc5-int
    function check_P2_timeNeverAddsToTheNumber(Terms memory t, uint128 gone, uint128 window, uint40 time, uint40 later, uint40 until) public {
        LimitManager.Policy memory p = policyOf(t, true);
        manager.wrote(address(vault), manager.digestOf(p), gone, window);
        vm.assume(later >= time);
        uint256 to = until > t.end ? t.end : until; // what comes after the end never counts, so 40 bits are enough
        uint256 from = later > t.start ? later : t.start;
        if (t.period > 0 && to > from) {
            uint256 first = ((time > t.start ? uint256(time) : t.start) - t.start) / t.period + 1;
            uint256 then = (from - t.start) / t.period + 1;
            uint256 last = (to - 1 - t.start) / t.period + 1;
            uint256 per = t.approvalAfter < t.limit ? t.approvalAfter : t.limit;
            vm.assume(first <= then && then <= last); // L1
            if (first < then) vm.assume(per * (last - then) + per <= per * (last - first)); // L2
        }
        vm.warp(time);
        uint256 left = manager.maxLoss(p, 0, until);
        vm.warp(later);
        assert(manager.maxLoss(p, 0, until) <= left);
    }

    /// P3. Whoever calls the functions of the owner, with whatever numbers, if it is not the account, nothing changes for it:
    /// no approval, and no way back for what was revoked or stopped. What was spent is only written by a payment (P0, P1).
    /// @custom:halmos --solver yices
    function check_P3_strangersChangeNothing(address caller, bytes4 what, uint256 a, uint256 b, uint256 c, uint256 d, uint256 e, bytes32 digest, uint256 epoch) public {
        vm.assume(caller != address(vault));
        vm.assume(what == LimitManager.revoke.selector || what == LimitManager.restore.selector || what == LimitManager.revokeAll.selector || what == LimitManager.approve.selector);
        bytes32 payment = keccak256(abi.encode(digest, uint256(0), SUPPLIER, a));
        (uint256 revoked, uint256 approved, bool stopped) = (manager.revoked(address(vault), digest), manager.approvals(address(vault), payment), manager.stopped(address(vault), digest));
        epoch = manager.epochs(address(vault));
        vm.prank(caller);
        (bool ok,) = address(manager).call(abi.encodeWithSelector(what, a, b, c, d, e));
        ok;
        assert(manager.revoked(address(vault), digest) == revoked && manager.approvals(address(vault), payment) == approved);
        assert(manager.stopped(address(vault), digest) == stopped && manager.epochs(address(vault)) == epoch);
    }

    /// P4. Once stopped or revoked, nothing is paid, whatever is asked.
    /// @custom:halmos --solver yices
    function check_P4_nothingLeavesWhatWasStopped(Terms memory t, uint40 time, address caller, address payee, uint256 amount, bool byGuardian) public {
        vm.warp(time);
        LimitManager.Policy memory p = policyOf(t, true);
        p.guardian = address(0x6A4D);
        if (byGuardian) { vm.prank(p.guardian); manager.stop(p, ""); }
        else { vm.prank(address(vault)); manager.revokeAll(); }
        assert(!redeem(caller, p, true, payee, amount));
        assert(manager.maxLoss(p, 0, type(uint256).max) == 0);
    }

    /// P5. An order that is paid was signed by the agent, for this payment and this carrier, in time. And it is never paid twice.
    /// @custom:halmos --solver yices
    function check_P5_ordersAreTheAgentsAndWorkOnce(uint40 time, address caller, address payee, uint256 amount, address redeemer, uint256 until, uint256 nonce, bytes32 r, bytes32 s, uint8 v) public {
        vm.warp(time);
        LimitManager.Policy memory p = policyOf(Terms(type(uint128).max, type(uint128).max, type(uint128).max, 0, 0, type(uint40).max), true);
        bytes memory order = abi.encode(redeemer, until, nonce, abi.encodePacked(r, s, v));
        if (!bring(caller, p, payee, amount, order)) return;
        assert(time < until && (redeemer == address(0) || redeemer == caller));
        bytes32 message = keccak256(abi.encode(keccak256("Order(bytes32 policy,uint256 permission,address payee,uint256 amount,address redeemer,uint256 until,uint256 nonce)"), manager.digestOf(p), uint256(0), payee, amount, redeemer, until, nonce));
        bytes32 domain = keccak256(abi.encode(keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"), keccak256("Taut"), keccak256("1"), uint256(31337), address(manager)));
        assert(ecrecover(keccak256(abi.encodePacked(hex"1901", domain, message)), v, r, s) == AGENT);
        assert(vault.calls() == 1 && vault.payee() == payee && vault.amount() == amount);
        assert(!bring(caller, p, payee, amount, order));
    }

    function bring(address caller, LimitManager.Policy memory p, address payee, uint256 amount, bytes memory order) private returns (bool ok) {
        bytes[] memory contexts = new bytes[](1);
        contexts[0] = abi.encode(p, new bytes(65), uint256(0), new address[](0), order);
        bytes[] memory executions = new bytes[](1);
        executions[0] = abi.encodePacked(coin, uint256(0), bytes4(0xa9059cbb), abi.encode(payee, amount));
        vm.prank(caller);
        (ok,) = address(manager).call(abi.encodeCall(LimitManager.redeemDelegations, (contexts, new bytes32[](1), executions)));
    }

    /// P6. The account itself obeys nobody but its owner and the manager.
    /// @custom:halmos --solver yices
    function check_P6_theAccountObeysTwo(address caller, address owner, address target, uint256 value, bytes32 data) public {
        vm.assume(owner != address(0));
        Account account = new Account(owner, address(manager));
        vm.assume(caller != owner && caller != address(account));
        vm.prank(caller);
        (bool ok,) = address(account).call(abi.encodeCall(Account.execute, (target, value, abi.encode(data))));
        assert(!ok);
        vm.assume(caller != address(manager));
        vm.prank(caller);
        (ok,) = address(account).call(abi.encodeCall(Account.executeFromExecutor, (data, abi.encodePacked(target, value, data))));
        assert(!ok);
    }
}
