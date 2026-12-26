// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

import {Account, Agent, LimitManager, TestToken, Vm} from "./Base.sol";

/// Somebody who holds the agent's key and does anything, in any order, for as
/// long as they like, while the owner, the clock and other people do things too.
contract Chaos is Agent {
    uint256 public constant KINDS = 4;
    LimitManager.Policy private g;
    bytes private signature;
    bytes32 public digest;
    uint256 public immutable UNTIL;

    uint256[KINDS] public number; // what maxLoss said at the start
    uint256[KINDS] public free; // paid without an approval
    uint256[KINDS] public approved; // paid with one
    uint256 public added; // money that came in later
    uint256 public toOutsiders;
    uint256 public payments;
    uint256 public refusals;
    string public broken;
    uint256 private nonces;
    bytes private lastOrder;
    bytes private lastPayment;
    uint256 private lastKind;
    bool private lastPaid;
    bool public over;
    bool[KINDS] public off;

    constructor() {
        prepare();
        uint40 start = uint40(clock());
        UNTIL = clock() + 45 days;
        g.account = address(account);
        g.agent = agent;
        g.guardian = guardian;
        // One that pays anyone, one with a cap and a threshold, one good once, and one that starts later and ends early.
        g.permissions.push(LimitManager.Permission(address(token), keccak256(""), true, 50e6, 20e6, 50e6, 1 days, start, type(uint40).max));
        g.permissions.push(LimitManager.Permission(address(token), hashOf(only(supplier)), false, 900e6, 400e6, 300e6, 7 days, start, type(uint40).max));
        g.permissions.push(LimitManager.Permission(address(token), hashOf(only(supplier)), false, 5000e6, 5000e6, 5000e6, 0, start, type(uint40).max));
        g.permissions.push(LimitManager.Permission(address(token), hashOf(only(supplier)), false, 70e6, 70e6, 60e6, 5 hours, start + 3 days, start + 20 days));
        digest = manager.digestOf(g);
        signature = sign(OWNER_KEY, digest);
        for (uint256 i; i < KINDS; i++) number[i] = manager.maxLoss(g, i, UNTIL);
    }

    /// In person, or with an order that somebody else brings.
    function agentPays(uint256 i, uint256 amount, bool outsider, address carrier) external {
        i %= KINDS;
        LimitManager.Permission memory p = g.permissions[i];
        amount = amount % 5 == 0 ? p.limit : amount % (uint256(p.perPayment) + 2);
        address to = outsider ? thief : supplier;
        bytes32 key = keccak256(abi.encode(digest, i, to, amount));
        bool wasApproved = manager.approvals(address(account), key) > clock();
        uint256 before = token.balanceOf(to);
        bool inPerson = uint160(carrier) % 2 == 0;
        bytes memory order = inPerson ? bytes("") : orderOf(AGENT_KEY, digest, i, to, amount, address(0), clock() + 1 hours, ++nonces);
        if (!inPerson) (lastOrder, lastPayment, lastKind) = (order, payToken(to, amount), i);
        try this.bring(inPerson ? agent : carrier, i, payToken(to, amount), order) {
            lastPaid = !inPerson;
            payments++;
            if (off[i] || over) broken = "a revoked permission paid";
            if (token.balanceOf(to) - before != amount) broken = "it paid another amount";
            if (outsider) { toOutsiders += amount; if (i != 0) broken = "somebody not on the list was paid"; }
            if (wasApproved && manager.approvals(address(account), key) == 0) approved[i] += amount; else free[i] += amount;
        } catch { refusals++; if (!inPerson) lastPaid = false; }
    }

    /// Somebody kept the last order and tries it again, here and under another permission.
    function somebodyRepeats(address who, uint256 other) external {
        if (lastOrder.length == 0) return;
        if (lastPaid) { try this.bring(who, lastKind, lastPayment, lastOrder) { broken = "an order was paid twice"; } catch {} }
        if (other % KINDS != lastKind) { try this.bring(who, other % KINDS, lastPayment, lastOrder) { broken = "an order worked for another permission"; } catch {} }
    }

    function strangerTries(uint256 i, address who, uint256 amount) external {
        if (who == agent || who == owner || who == address(0)) return;
        if (who == address(manager) || who == address(account)) return; // nobody can sign as a contract
        try this.go(who, i % KINDS, payToken(who, amount % 10e6 + 1)) { broken = "a stranger used a permission"; } catch {}
        vm.prank(who);
        try account.execute(address(token), 0, abi.encodeCall(TestToken.transfer, (who, 1))) { if (who != account.owner()) broken = "a stranger used the account"; } catch {}
        vm.prank(who);
        try account.executeFromExecutor(0, payToken(who, 1)) { broken = "a stranger spoke for the manager"; } catch {}
        vm.prank(who);
        manager.revokeAll(); // only of their own
        if (who != guardian) { vm.prank(who); try manager.stop(g, stopOf(uint256(keccak256(abi.encode(who))) >> 1, digest)) { broken = "a stranger stopped the policy"; } catch {} }
        try this.bring(who, i % KINDS, payToken(who, 1), orderOf(GUARDIAN_KEY, digest, i % KINDS, who, 1, address(0), clock() + 1, amount)) { broken = "the guardian signed an order"; } catch {}
        vm.prank(who);
        manager.approve(digest, i % KINDS, who, 1, type(uint256).max);
    }

    function timePasses(uint256 by) external {
        uint256 to = clock() + (by % 4 == 0 ? by % 9 days : by % 6 hours);
        if (to < UNTIL) vm.warp(to);
    }

    function ownerApproves(uint256 i, uint256 amount) external { i %= KINDS; asOwner(abi.encodeCall(LimitManager.approve, (digest, i, supplier, amount % (uint256(g.permissions[i].perPayment) + 1), clock() + 15 minutes))); }
    function ownerRevokes(uint256 i) external { off[i % KINDS] = true; asOwner(abi.encodeCall(LimitManager.revoke, (digest, 1 << (i % KINDS)))); }
    function ownerRestores(uint256 i) external { off[i % KINDS] = false; asOwner(abi.encodeCall(LimitManager.restore, (digest, 1 << (i % KINDS)))); }
    function ownerRevokesAll(uint256 dice) external { if (dice % 40 == 0) { over = true; asOwner(abi.encodeCall(LimitManager.revokeAll, ())); } }
    function guardianStops(uint256 dice, address carrier) external { if (dice % 40 == 0) { over = true; vm.prank(carrier); manager.stop(g, stopOf(GUARDIAN_KEY, digest)); } }
    function moneyArrives(uint256 amount) external { amount %= 1000e6; added += amount; token.mint(address(account), amount); }

    function go(address who, uint256 i, bytes memory execution) external { require(msg.sender == address(this)); redeem(who, g, signature, i, listOf(g, i), execution); }
    function bring(address who, uint256 i, bytes memory execution, bytes memory order) external { require(msg.sender == address(this)); redeem(who, g, signature, i, listOf(g, i), execution, order); }
    function left(uint256 i) external view returns (uint256) { return manager.maxLoss(g, i, UNTIL); }
    function world() external view returns (LimitManager, TestToken, Account, address, address, address) { return (manager, token, account, owner, supplier, thief); }
    function limitOf(uint256 i) external view returns (uint256 limit, uint256 windows) { LimitManager.Permission memory p = g.permissions[i]; uint256 to = UNTIL < p.end ? UNTIL : p.end; return (p.limit, p.period == 0 ? 1 : (to - 1 - p.start) / p.period + 1); }
}

contract InvariantsTest {
    Chaos private chaos;

    function setUp() public { chaos = new Chaos(); }
    function targetContracts() public view returns (address[] memory list) { list = new address[](1); list[0] = address(chaos); }

    struct Target { address addr; bytes4[] selectors; }
    /// Only what somebody in the world would do. `go` and `bring` are how the others do it, and called alone they always fail.
    function targetSelectors() public view returns (Target[] memory list) {
        bytes4[] memory s = new bytes4[](10);
        (s[0], s[1], s[2], s[3], s[4]) = (Chaos.agentPays.selector, Chaos.somebodyRepeats.selector, Chaos.strangerTries.selector, Chaos.timePasses.selector, Chaos.ownerApproves.selector);
        (s[5], s[6], s[7], s[8], s[9]) = (Chaos.ownerRevokes.selector, Chaos.ownerRestores.selector, Chaos.ownerRevokesAll.selector, Chaos.guardianStops.selector, Chaos.moneyArrives.selector);
        list = new Target[](1);
        list[0] = Target(address(chaos), s);
    }

    /// The promise of the app: without the owner's hand, no more leaves than was said at the start.
    function invariant_theNumberIsNeverPassed() public view {
        for (uint256 i; i < chaos.KINDS(); i++) require(chaos.free(i) <= chaos.number(i), "more left than the number said");
    }

    /// What has left and what still can never add up to more than what was said.
    function invariant_theNumberOnlyGoesDown() public view {
        for (uint256 i; i < chaos.KINDS(); i++) require(chaos.free(i) + chaos.left(i) <= chaos.number(i), "the number went up");
    }

    /// Not even approvals open the limit of a period.
    function invariant_approvalsStayInsideTheLimit() public view {
        for (uint256 i; i < chaos.KINDS(); i++) { (uint256 limit, uint256 windows) = chaos.limitOf(i); require(chaos.free(i) + chaos.approved(i) <= limit * windows, "more than the limits"); }
    }

    /// No money is made or lost: it is in the account, with the supplier or with the thief.
    function invariant_everyCentIsSomewhere() public view {
        (, TestToken token, Account account,, address supplier, address thief) = chaos.world();
        require(token.balanceOf(address(account)) + token.balanceOf(supplier) + token.balanceOf(thief) == 1_000_000e6 + chaos.added(), "money went missing");
        require(token.balanceOf(thief) == chaos.toOutsiders() && chaos.toOutsiders() <= chaos.number(0), "outsiders got more than the open permission allows");
    }

    function invariant_theAccountGivesNobodyElseARight() public view {
        (LimitManager manager, TestToken token, Account account, address owner, address supplier, address thief) = chaos.world();
        require(account.owner() == owner && account.MANAGER() == address(manager));
        require(token.allowance(address(account), supplier) == 0 && token.allowance(address(account), thief) == 0);
    }

    function invariant_nothingWasSeenBreaking() public view { require(bytes(chaos.broken()).length == 0, chaos.broken()); }
}
