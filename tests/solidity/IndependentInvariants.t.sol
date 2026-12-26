// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

import {Account, Agent, LimitManager} from "./Base.sol";

/// Two accounts of one owner with one agent, in ether and in tokens, each with
/// three policies at once: one signed for now, one for the next epoch and one
/// for a far one. What is asked is whether anything of one leaks into another.
contract TwoAccounts is Agent {
    uint256 public constant KINDS = 2;
    Account public other;
    uint256 public immutable UNTIL;
    LimitManager.Policy[2][3] private g; // [which policy][which account]
    bytes[2][3] private signatures;
    uint256[2] public number;
    uint256[2] public left;
    bool[2] public over;
    uint256 public paid;
    string public broken;
    uint256 private nonces;

    constructor() {
        prepare();
        other = new Account(owner, address(manager));
        token.mint(address(other), 1_000_000e6);
        vm.deal(address(other), 1_000 ether);
        UNTIL = clock() + 40 days;
        for (uint256 a; a < 2; a++) for (uint256 k; k < 3; k++) {
            LimitManager.Policy storage p = g[k][a];
            (p.account, p.agent, p.salt) = (a == 0 ? address(account) : address(other), agent, k);
            p.epoch = k == 0 ? 0 : k == 1 ? 1 : 2 ** 40;
            p.permissions.push(LimitManager.Permission(a == 0 ? address(0) : address(token), keccak256(""), true, 1e6, 6e5, 9e5, 1 days, uint40(clock()), type(uint40).max));
            p.permissions.push(LimitManager.Permission(a == 0 ? address(0) : address(token), hashOf(only(supplier)), false, 3e6, 3e6, 3e6, 7 days, uint40(clock()), type(uint40).max));
            signatures[k][a] = sign(OWNER_KEY, manager.digestOf(p));
            if (k == 0) number[a] = manager.maxLoss(p, 0, UNTIL) + manager.maxLoss(p, 1, UNTIL);
        }
    }

    function held(uint256 a) public view returns (uint256) { address who = a == 0 ? address(account) : address(other); return a == 0 ? who.balance : token.balanceOf(who); }

    function spend(uint256 k, uint256 a, uint256 signedFor, uint256 index, uint256 amount, bool byOrder, bool toThief) external {
        (k, a, signedFor, index) = (k % 3, a % 2, signedFor % 8 == 0 ? 1 - a % 2 : a % 2, index % 2);
        amount = amount % 7 == 0 ? 6e5 : amount % 4e6;
        address to = toThief ? thief : supplier;
        bytes memory execution = a == 0 ? abi.encodePacked(to, amount) : payToken(to, amount);
        bytes memory order = byOrder ? orderOf(AGENT_KEY, manager.digestOf(g[k][signedFor]), index, to, amount, address(0), clock() + 60, ++nonces) : bytes("");
        uint256[2] memory before = [held(0), held(1)];
        try this.go(k, a, signedFor, index, execution, order) {
            paid++;
            left[a] += amount;
            if (k != 0) broken = "a policy of another epoch paid";
            if (signedFor != a) broken = "a signature of one account worked for the other";
            if (over[a]) broken = "a revoked policy paid";
            if (toThief && index == 1) broken = "a stranger was paid";
            if (before[a] - held(a) != amount || held(1 - a) != before[1 - a]) broken = "other money moved";
        } catch {}
    }
    function go(uint256 k, uint256 a, uint256 signedFor, uint256 index, bytes memory execution, bytes memory order) external { redeem(order.length == 0 ? agent : thief, g[k][a], signatures[k][signedFor], index, index == 0 ? new address[](0) : only(supplier), execution, order); }

    function timePasses(uint256 by) external { uint256 to = clock() + by % 2 days; if (to < UNTIL) vm.warp(to); }
    function revokeAll(uint256 a, uint256 dice) external { if (dice % 25 != 0) return; a %= 2; over[a] = true; vm.prank(owner); (a == 0 ? account : other).execute(address(manager), 0, abi.encodeCall(LimitManager.revokeAll, ())); }
}

contract IndependentInvariantsTest {
    TwoAccounts private world;
    struct Target { address addr; bytes4[] selectors; }

    function setUp() public { world = new TwoAccounts(); }
    function targetContracts() public view returns (address[] memory list) { list = new address[](1); list[0] = address(world); }
    function targetSelectors() public view returns (Target[] memory list) { bytes4[] memory s = new bytes4[](3); (s[0], s[1], s[2]) = (TwoAccounts.spend.selector, TwoAccounts.timePasses.selector, TwoAccounts.revokeAll.selector); list = new Target[](1); list[0] = Target(address(world), s); }

    function invariant_oneAccountNeverPaysForAnother() public view { require(bytes(world.broken()).length == 0, world.broken()); }
    function invariant_theSumOfTheNumbersIsNeverPassed() public view { for (uint256 a; a < 2; a++) require(world.left(a) <= world.number(a), "more left than the numbers of its permissions"); }
}
