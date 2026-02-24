# PF on Loop

Pump.fun-style launchpad on **BSC Testnet** with **real on-chain bonding curves**.

## Structure
- `contracts` Solidity contracts (Hardhat)
- `frontend` React + Vite UI
- `backend` Express API (metadata only)

## Install
```bash
npm install
```

## Deploy contracts (BSC Testnet)
1. Copy `.env.example` to `.env` and fill in:
   - `BSC_TESTNET_RPC_URL`
   - `DEPLOYER_PRIVATE_KEY`

2. Compile + deploy:
```bash
npm run compile
npm run deploy:bsc-testnet
```

3. Take the **TokenFactory** address printed in the deploy output and add to frontend:
```bash
# in frontend/.env
VITE_FACTORY_ADDRESS=0xYourFactoryAddress
```

Optional:
```bash
VITE_BSC_TESTNET_RPC=https://data-seed-prebsc-1-s1.binance.org:8545
VITE_API_URL=http://localhost:4000
```

## Run backend (metadata)
```bash
npm run dev:backend
```

## Run frontend
```bash
npm run dev
```

## Hosting backend
### Render (one-click)
- File: `backend/render.yaml`
- Render will use:
  - Build: `npm install --omit=dev`
  - Start: `node src/index.js`

### Railway
- File: `backend/railway.json`
- Start: `node src/index.js`

## Notes
- Buys/sells are on-chain via the bonding curve contract.
- Backend stores token metadata + price history only.
- Each token has a **fixed 1,000,000,000 supply** (all held by the curve contract).
- Selling requires a one-time ERC-20 approval.
- Token amounts are **whole tokens only** (18 decimals internally).
- When **market cap reaches 100,000 tBNB**, liquidity is added on PCS v2 and **100% LP tokens are timelocked for 1 year**.
- Platform fee: **5%** on buys and sells (BNB).
