// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title The account the money stays in
/// @notice It obeys its owner, and the limit manager. The agent never holds the
/// money or the key to it. The same code works for an ordinary address that
/// takes it on with EIP-7702: with nothing in its slot, it owns itself.
contract Account {
    address public immutable MANAGER;

    /// The owner lives in a slot of its own (ERC-7201, "taut.account.owner"). An address
    /// that used another wallet before, with EIP-7702, may have left things in slot 0.
    bytes32 private constant OWNER = keccak256(abi.encode(uint256(keccak256("taut.account.owner")) - 1)) & ~bytes32(uint256(0xff));

    error NotAllowed();

    constructor(address owner_, address manager) {
        bytes32 slot = OWNER;
        assembly { sstore(slot, owner_) }
        MANAGER = manager;
    }

    receive() external payable {}

    function owner() public view returns (address who) {
        bytes32 slot = OWNER;
        assembly { who := sload(slot) }
        if (who == address(0)) who = address(this);
    }

    /// @notice The owner can do anything.
    function execute(address target, uint256 value, bytes calldata data) external payable returns (bytes memory) {
        if (msg.sender != owner()) revert NotAllowed();
        return _call(target, value, data);
    }

    /// @notice The limit manager can move what its permissions allow. Named as in ERC-7579.
    function executeFromExecutor(bytes32, bytes calldata execution) external returns (bytes[] memory out) {
        if (msg.sender != MANAGER) revert NotAllowed();
        out = new bytes[](1);
        out[0] = _call(address(bytes20(execution[:20])), uint256(bytes32(execution[20:52])), execution[52:]);
    }

    /// @notice ERC-1271: a signature is the account's if it is its owner's. Only the limit manager
    /// may ask, so what the owner signs for one account is never good for anything else.
    function isValidSignature(bytes32 digest, bytes calldata signature) external view returns (bytes4) {
        if (msg.sender != MANAGER || signature.length != 65) return 0xffffffff;
        bytes32 s = bytes32(signature[32:64]);
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return 0xffffffff;
        address signer = ecrecover(digest, uint8(signature[64]), bytes32(signature[:32]), s);
        return signer != address(0) && signer == owner() ? this.isValidSignature.selector : bytes4(0xffffffff);
    }

    function _call(address target, uint256 value, bytes calldata data) private returns (bytes memory) {
        (bool ok, bytes memory out) = target.call{value: value}(data);
        if (!ok) assembly { revert(add(out, 32), mload(out)) }
        return out;
    }
}
