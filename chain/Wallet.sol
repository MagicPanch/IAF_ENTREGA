// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {AccountERC7579} from "@openzeppelin/contracts/account/extensions/draft-AccountERC7579.sol";
import {IEntryPoint, PackedUserOperation} from "@openzeppelin/contracts/interfaces/draft-IERC4337.sol";
import {IERC7579Validator, IERC7579Module, IERC7579Execution} from "@openzeppelin/contracts/interfaces/draft-IERC7579.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract ValidationModule is IERC7579Validator {
    mapping(address => address) public owners;

    function onInstall(bytes calldata data) external { owners[msg.sender] = abi.decode(data, (address)); }
    function onUninstall(bytes calldata) external { delete owners[msg.sender]; }
    function isModuleType(uint256 moduleTypeId) external pure returns (bool) { return moduleTypeId == 1; }

    function validateUserOp(PackedUserOperation calldata op, bytes32 hash) external view returns (uint256) {
        return signedByOwner(msg.sender, hash, op.signature) ? 0 : 1;
    }

    function isValidSignatureWithSender(address, bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        return signedByOwner(msg.sender, hash, signature) ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }

    function signedByOwner(address account, bytes32 hash, bytes calldata signature) private view returns (bool) {
        (address signer, ECDSA.RecoverError error,) = ECDSA.tryRecover(
            MessageHashUtils.toEthSignedMessageHash(hash), signature
        );
        return error == ECDSA.RecoverError.NoError && signer != address(0) && owners[account] == signer;
    }
}

contract TransferModule is IERC7579Module {
    ERC20 public immutable token;
    mapping(address => bool) private enabled;

    constructor(ERC20 demoToken) { token = demoToken; }

    function onInstall(bytes calldata) external { enabled[msg.sender] = true; }
    function onUninstall(bytes calldata) external { delete enabled[msg.sender]; }
    function isModuleType(uint256 moduleTypeId) external pure returns (bool) { return moduleTypeId == 2; }

    function send(address recipient, uint256 amount) external {
        require(enabled[msg.sender] && recipient != address(0) && amount > 0, "Invalid transfer");
        bytes[] memory result = IERC7579Execution(msg.sender).executeFromExecutor(
            bytes32(0), abi.encodePacked(address(token), uint256(0), abi.encodeCall(ERC20.transfer, (recipient, amount)))
        );
        require(abi.decode(result[0], (bool)), "Transfer failed");
    }
}

contract DemoAccount is AccountERC7579 {
    IEntryPoint private immutable demoEntryPoint;

    constructor(IEntryPoint ep, address validator, address executor, address owner) {
        demoEntryPoint = ep;
        _installModule(1, validator, abi.encode(owner));
        _installModule(2, executor, "");
    }

    function entryPoint() public view override returns (IEntryPoint) { return demoEntryPoint; }
    function _rawSignatureValidation(bytes32, bytes calldata) internal pure override returns (bool) { return false; }
}

contract DemoToken is ERC20 {
    address private immutable issuer = msg.sender;
    constructor() ERC20("IAF Test", "IAF") {}
    function decimals() public pure override returns (uint8) { return 2; }
    function mint(address account, uint256 amount) external {
        require(msg.sender == issuer, "Only demo issuer");
        _mint(account, amount);
    }
}

contract DemoFactory {
    IEntryPoint public immutable entryPoint;
    DemoToken public immutable token;
    ValidationModule public immutable validator;
    TransferModule public immutable executor;
    mapping(address => address) public accounts;
    mapping(address => bool) public isAccount;

    constructor(IEntryPoint ep) {
        entryPoint = ep;
        token = new DemoToken();
        validator = new ValidationModule();
        executor = new TransferModule(token);
    }

    function create(address owner) external returns (address account) {
        require(owner != address(0), "Invalid owner");
        account = accounts[owner];
        if (account != address(0)) return account;
        account = address(new DemoAccount(entryPoint, address(validator), address(executor), owner));
        accounts[owner] = account;
        isAccount[account] = true;
        token.mint(account, 10_000);
    }
}
