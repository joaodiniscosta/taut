// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Account} from "../../contracts/Account.sol";
import {LimitManager} from "../../contracts/LimitManager.sol";
import {TestToken} from "../../contracts/TestToken.sol";

/// The few cheatcodes of Foundry that these tests need, so that they depend on nothing else.
interface Vm {
    function addr(uint256 key) external pure returns (address);
    function sign(uint256 key, bytes32 digest) external pure returns (uint8 v, bytes32 r, bytes32 s);
    function prank(address who) external;
    function warp(uint256 time) external;
    function getBlockTimestamp() external view returns (uint256);
    function deal(address who, uint256 amount) external;
    function etch(address who, bytes calldata code) external;
    function store(address who, bytes32 slot, bytes32 value) external;
    function chainId(uint256 id) external;
    function assume(bool ok) external pure;
    function expectRevert() external;
    function expectRevert(bytes4 reason) external;
    function expectRevert(bytes calldata reason) external;
}

abstract contract Base {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 internal constant OWNER_KEY = 0xA11CE;
    uint256 internal constant DAY = 1 days;

    LimitManager internal manager;
    TestToken internal token;
    Account internal account;
    address internal owner = vm.addr(OWNER_KEY);
    address internal agent = address(0xA6E47);
    address internal supplier = address(0x5011);
    address internal thief = address(0xBAD);

    function prepare() internal {
        vm.warp(1_800_000_000);
        manager = new LimitManager();
        token = new TestToken();
        account = new Account(owner, address(manager));
        token.mint(address(account), 1_000_000e6);
        vm.deal(address(account), 1_000 ether);
    }

    /// The optimizer takes block.timestamp for a constant within a call, which vm.warp breaks.
    function clock() internal view returns (uint256) { return vm.getBlockTimestamp(); }

    function leafOf(address payee) internal pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(payee))));
    }

    function sign(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function payToken(address to, uint256 amount) internal view returns (bytes memory) {
        return abi.encodePacked(address(token), uint256(0), abi.encodeCall(TestToken.transfer, (to, amount)));
    }
}

/// Builds and redeems grants the way an agent would.
abstract contract Agent is Base {
    function permission(bytes32 payees, uint128 limit, uint40 period) internal view returns (LimitManager.Permission memory) {
        return LimitManager.Permission(address(token), payees, limit, limit, limit, period, uint40(clock()), type(uint40).max);
    }

    function grantOf(LimitManager.Permission memory p) internal view returns (LimitManager.Grant memory g) {
        g.account = address(account);
        g.agent = agent;
        g.permissions = new LimitManager.Permission[](1);
        g.permissions[0] = p;
        g.salt = 1;
    }

    function redeem(address who, LimitManager.Grant memory g, bytes memory signature, uint256 index, bytes32[] memory proof, bytes memory execution) internal {
        bytes[] memory contexts = new bytes[](1);
        contexts[0] = abi.encode(g, signature, index, proof);
        bytes[] memory executions = new bytes[](1);
        executions[0] = execution;
        vm.prank(who);
        manager.redeemDelegations(contexts, new bytes32[](1), executions);
    }

    function pay(LimitManager.Grant memory g, address to, uint256 amount) internal {
        redeem(agent, g, sign(OWNER_KEY, manager.digestOf(g)), 0, new bytes32[](0), payToken(to, amount));
    }

    function asOwner(bytes memory data) internal {
        vm.prank(owner);
        account.execute(address(manager), 0, data);
    }
}
