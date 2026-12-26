// SPDX-License-Identifier: AGPL-3.0-only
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
    function getChainId() external view returns (uint256);
    function assume(bool ok) external pure;
    function expectRevert() external;
    function expectRevert(bytes4 reason) external;
    function expectRevert(bytes calldata reason) external;
}

abstract contract Base {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 internal constant OWNER_KEY = 0xA11CE;
    uint256 internal constant DAY = 1 days;
    address internal constant ANYONE = address(0); // only here: in the contract it is a field of its own

    LimitManager internal manager;
    TestToken internal token;
    Account internal account;
    address internal owner = vm.addr(OWNER_KEY);
    uint256 internal constant AGENT_KEY = 0xA6E47;
    uint256 internal constant GUARDIAN_KEY = 0x6A4D;
    address internal agent = vm.addr(AGENT_KEY);
    address internal guardian = vm.addr(GUARDIAN_KEY);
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

    /// The hash of a list of payees, as in EIP-712.
    function hashOf(address[] memory list) internal pure returns (bytes32) { return keccak256(abi.encodePacked(list)); }

    function only(address who) internal pure returns (address[] memory list) {
        list = new address[](1);
        list[0] = who;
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
    function permission(address payee, uint128 limit, uint40 period) internal view returns (LimitManager.Permission memory) {
        return LimitManager.Permission(address(token), payee == ANYONE ? keccak256("") : hashOf(only(payee)), payee == ANYONE, limit, limit, limit, period, uint40(clock()), type(uint40).max);
    }

    function grantOf(LimitManager.Permission memory p) internal view returns (LimitManager.Policy memory g) {
        g.account = address(account);
        g.agent = agent;
        g.permissions = new LimitManager.Permission[](1);
        g.permissions[0] = p;
        g.salt = 1;
    }

    /// The list that goes with a permission of these tests: the supplier, unless it pays anyone.
    function listOf(LimitManager.Policy memory g, uint256 index) internal view returns (address[] memory) {
        return index >= g.permissions.length || g.permissions[index].anyone ? new address[](0) : only(supplier);
    }

    function redeem(address who, LimitManager.Policy memory g, bytes memory signature, uint256 index, address[] memory payees, bytes memory execution) internal {
        redeem(who, g, signature, index, payees, execution, "");
    }

    function redeem(address who, LimitManager.Policy memory g, bytes memory signature, uint256 index, address[] memory payees, bytes memory execution, bytes memory order) internal {
        bytes[] memory contexts = new bytes[](1);
        contexts[0] = abi.encode(g, signature, index, payees, order);
        bytes[] memory executions = new bytes[](1);
        executions[0] = execution;
        vm.prank(who);
        manager.redeemDelegations(contexts, new bytes32[](1), executions);
    }

    function pay(LimitManager.Policy memory g, address to, uint256 amount) internal {
        redeem(agent, g, sign(OWNER_KEY, manager.digestOf(g)), 0, listOf(g, 0), payToken(to, amount));
    }

    bytes32 internal constant EIP712 = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    /// Written again here, so that a mistake in the contract is not repeated by its test.
    function typed(bytes32 message) internal view returns (bytes32) {
        return keccak256(abi.encodePacked(hex"1901", keccak256(abi.encode(EIP712, keccak256("Taut"), keccak256("1"), vm.getChainId(), address(manager))), message));
    }

    function orderOf(uint256 key, bytes32 digest, uint256 index, address payee, uint256 amount, address redeemer, uint256 until, uint256 nonce) internal view returns (bytes memory) {
        bytes32 id = typed(keccak256(abi.encode(keccak256("Order(bytes32 policy,uint256 permission,address payee,uint256 amount,address redeemer,uint256 until,uint256 nonce)"), digest, index, payee, amount, redeemer, until, nonce)));
        return abi.encode(redeemer, until, nonce, sign(key, id));
    }

    function stopOf(uint256 key, bytes32 digest) internal view returns (bytes memory) {
        return sign(key, typed(keccak256(abi.encode(keccak256("Stop(bytes32 policy)"), digest))));
    }

    function asOwner(bytes memory data) internal {
        vm.prank(owner);
        account.execute(address(manager), 0, data);
    }
}
