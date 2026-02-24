// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "./PumpToken.sol";

interface IUniswapV2Router02 {
    function addLiquidityETH(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity);
}

contract BondingCurve is ReentrancyGuard {
    uint256 public constant TOKEN_UNIT = 1e18;

    PumpToken public immutable token;
    address public feeRecipient;
    address public immutable router;
    address public immutable wbnb;
    address public immutable timelock;
    address public immutable creator;
    uint256 public feeBps;
    uint256 public basePrice;
    uint256 public slope;
    uint256 public mcapThreshold;
    bool public launched;

    event Bought(address indexed buyer, uint256 amount, uint256 cost);
    event Sold(address indexed seller, uint256 amount, uint256 payout);
    event Launched(address indexed pairReceiver, uint256 amountToken, uint256 amountETH, uint256 liquidity);
    event FeeRecipientUpdated(address indexed recipient);
    event FeeBpsUpdated(uint256 feeBps);

    constructor(
        address token_,
        address feeRecipient_,
        uint256 feeBps_,
        uint256 basePrice_,
        uint256 slope_,
        address router_,
        address wbnb_,
        uint256 mcapThreshold_,
        address timelock_,
        address creator_
    ) {
        require(feeRecipient_ != address(0), "BAD_FEE_RECIPIENT");
        require(router_ != address(0), "BAD_ROUTER");
        require(wbnb_ != address(0), "BAD_WBNB");
        require(timelock_ != address(0), "BAD_TIMELOCK");
        require(creator_ != address(0), "BAD_CREATOR");
        require(feeBps_ <= 1000, "FEE_TOO_HIGH");
        token = PumpToken(token_);
        feeRecipient = feeRecipient_;
        feeBps = feeBps_;
        basePrice = basePrice_;
        slope = slope_;
        router = router_;
        wbnb = wbnb_;
        mcapThreshold = mcapThreshold_;
        timelock = timelock_;
        creator = creator_;
    }

    function getSoldTokens() public view returns (uint256) {
        uint256 reserve = token.balanceOf(address(this));
        return (token.totalSupply() - reserve) / TOKEN_UNIT;
    }

    function getPrice() public view returns (uint256) {
        return basePrice + slope * getSoldTokens();
    }

    function getMarketCap() public view returns (uint256) {
        return getPrice() * (token.totalSupply() / TOKEN_UNIT);
    }

    function getCost(uint256 amount) public view returns (uint256) {
        uint256 tokens = amount / TOKEN_UNIT;
        require(tokens * TOKEN_UNIT == amount, "WHOLE_TOKENS_ONLY");
        uint256 s1 = getSoldTokens();
        uint256 s2 = s1 + tokens;
        uint256 curveCost = basePrice * tokens + (slope * (s2 * s2 - s1 * s1)) / 2;
        return _withFee(curveCost);
    }

    function getPayout(uint256 amount) public view returns (uint256) {
        uint256 curveReturn = _curveReturn(amount);
        return _withoutFee(curveReturn);
    }

    function _curveReturn(uint256 amount) internal view returns (uint256) {
        uint256 tokens = amount / TOKEN_UNIT;
        require(tokens * TOKEN_UNIT == amount, "WHOLE_TOKENS_ONLY");
        uint256 s2 = getSoldTokens();
        require(s2 >= tokens, "INSUFFICIENT_SUPPLY");
        uint256 s1 = s2 - tokens;
        return basePrice * tokens + (slope * (s2 * s2 - s1 * s1)) / 2;
    }

    function buy(uint256 amount) external payable nonReentrant {
        require(!launched, "LAUNCHED");
        uint256 cost = getCost(amount);
        require(msg.value >= cost, "INSUFFICIENT_PAYMENT");
        require(token.balanceOf(address(this)) >= amount, "INSUFFICIENT_RESERVE");
        require(token.transfer(msg.sender, amount), "TRANSFER_FAILED");
        _distributeFee(cost);
        _refundExcess(cost);
        emit Bought(msg.sender, amount, cost);
        if (getMarketCap() >= mcapThreshold) {
            _launch();
        }
    }

    function sell(uint256 amount) external nonReentrant {
        require(!launched, "LAUNCHED");
        uint256 curveReturn = _curveReturn(amount);
        uint256 payout = _withoutFee(curveReturn);
        uint256 fee = curveReturn - payout;
        require(token.transferFrom(msg.sender, address(this), amount), "TRANSFER_FROM_FAILED");
        (bool ok, ) = payable(msg.sender).call{ value: payout }("");
        require(ok, "PAYOUT_FAILED");
        if (fee > 0) {
            (bool feeOk, ) = payable(feeRecipient).call{ value: fee }("");
            require(feeOk, "FEE_TRANSFER_FAILED");
        }
        emit Sold(msg.sender, amount, payout);
    }

    function launch() external nonReentrant {
        require(!launched, "LAUNCHED");
        require(getMarketCap() >= mcapThreshold, "THRESHOLD_NOT_MET");
        _launch();
    }

    function updateFeeRecipient(address recipient) external {
        require(msg.sender == feeRecipient, "NOT_AUTHORIZED");
        require(recipient != address(0), "BAD_FEE_RECIPIENT");
        feeRecipient = recipient;
        emit FeeRecipientUpdated(recipient);
    }

    function updateFeeBps(uint256 bps) external {
        require(msg.sender == feeRecipient, "NOT_AUTHORIZED");
        require(bps <= 1000, "FEE_TOO_HIGH");
        feeBps = bps;
        emit FeeBpsUpdated(bps);
    }

    function _launch() internal {
        launched = true;
        uint256 tokenAmount = token.balanceOf(address(this));
        uint256 balance = address(this).balance;
        require(tokenAmount > 0, "NO_TOKENS");
        require(balance > 0, "NO_BNB");

        uint256 liquidityBNB = balance;
        token.approve(router, tokenAmount);

        (uint256 amountToken, uint256 amountETH, uint256 liquidity) = IUniswapV2Router02(router)
            .addLiquidityETH{ value: liquidityBNB }(
                address(token),
                tokenAmount,
                0,
                0,
                timelock,
                block.timestamp + 1200
            );

        emit Launched(timelock, amountToken, amountETH, liquidity);
    }

    function _withFee(uint256 amount) internal view returns (uint256) {
        return amount + (amount * feeBps) / 10000;
    }

    function _withoutFee(uint256 amount) internal view returns (uint256) {
        return amount - (amount * feeBps) / 10000;
    }

    function _distributeFee(uint256 amount) internal {
        uint256 fee = (amount * feeBps) / 10000;
        if (fee > 0) {
            (bool ok, ) = payable(feeRecipient).call{ value: fee }("");
            require(ok, "FEE_TRANSFER_FAILED");
        }
    }

    function _refundExcess(uint256 cost) internal {
        if (msg.value > cost) {
            (bool ok, ) = payable(msg.sender).call{ value: msg.value - cost }("");
            require(ok, "REFUND_FAILED");
        }
    }

    receive() external payable {}
}
