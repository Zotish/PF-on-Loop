import React, { useEffect, useMemo, useState } from "react";
import { BrowserProvider, Contract, Interface, JsonRpcProvider, ethers } from "ethers";
import TokenFactoryJson from "./abi/TokenFactory.json";
import BondingCurveJson from "./abi/BondingCurve.json";
import PumpTokenJson from "./abi/PumpToken.json";
import PriceChart from "./components/PriceChart.jsx";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";
const FACTORY_ADDRESS = import.meta.env.VITE_FACTORY_ADDRESS || "";
const RPC_URL =
  import.meta.env.VITE_BSC_TESTNET_RPC ||
  "https://data-seed-prebsc-1-s1.binance.org:8545";

const BSC_TESTNET = {
  chainId: "0x61",
  chainName: "BSC Testnet",
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: [RPC_URL],
  blockExplorerUrls: ["https://testnet.bscscan.com"]
};

const TOKEN_DECIMALS = 18;

function App() {
  const [wallet, setWallet] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [tokens, setTokens] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [txStatus, setTxStatus] = useState("");

  const [form, setForm] = useState({
    name: "",
    symbol: "",
    description: "",
    imageUrl: ""
  });

  const [trade, setTrade] = useState({
    tokenId: "",
    amount: ""
  });

  const isOnBscTestnet = useMemo(() => chainId === "0x61" || chainId === 97, [chainId]);
  const readProvider = useMemo(() => new JsonRpcProvider(RPC_URL), []);

  async function fetchTokens() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/api/tokens`);
      if (!res.ok) throw new Error("Failed to load tokens");
      const data = await res.json();
      const enriched = await Promise.all(
        data.map(async (token) => {
          try {
            const curve = new Contract(token.curveAddress, BondingCurveJson.abi, readProvider);
            const pump = new Contract(token.tokenAddress, PumpTokenJson.abi, readProvider);
            const [priceWei, supplyWei, mcapWei, thresholdWei, launched, soldTokens] =
              await Promise.all([
                curve.getPrice(),
                pump.totalSupply(),
                curve.getMarketCap(),
                curve.mcapThreshold(),
                curve.launched(),
                curve.getSoldTokens()
              ]);
            const history = await fetchHistory(token.id);
            return {
              ...token,
              price: Number(ethers.formatEther(priceWei)),
              supply: Number(ethers.formatUnits(supplyWei, TOKEN_DECIMALS)),
              marketCap: Number(ethers.formatEther(mcapWei)),
              mcapThreshold: Number(ethers.formatEther(thresholdWei)),
              launched,
              soldTokens: Number(ethers.formatUnits(soldTokens, 0)),
              history
            };
          } catch (err) {
            return { ...token, price: 0, supply: 0, chainError: true };
          }
        })
      );
      setTokens(enriched);
    } catch (err) {
      setError(err.message || "Failed to load");
    } finally {
      setLoading(false);
    }
  }

  async function fetchHistory(tokenId) {
    try {
      const res = await fetch(`${API_URL}/api/tokens/${tokenId}/history`);
      if (!res.ok) return [];
      return await res.json();
    } catch (err) {
      return [];
    }
  }

  useEffect(() => {
    fetchTokens();
  }, []);

  async function connectWallet() {
    if (!window.ethereum) {
      setError("MetaMask not found. Install it to continue.");
      return;
    }

    try {
      const provider = new BrowserProvider(window.ethereum);
      const accounts = await provider.send("eth_requestAccounts", []);
      const network = await provider.getNetwork();
      setWallet(accounts[0]);
      setChainId(Number(network.chainId));

      window.ethereum.on("chainChanged", (id) => setChainId(id));
      window.ethereum.on("accountsChanged", (accountsChanged) => {
        setWallet(accountsChanged[0] || null);
      });
    } catch (err) {
      setError(err.message || "Wallet connection failed");
    }
  }

  async function switchToBscTestnet() {
    if (!window.ethereum) return;
    try {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [BSC_TESTNET]
      });
    } catch (err) {
      setError(err.message || "Network switch failed");
    }
  }

  async function createToken(e) {
    e.preventDefault();
    setError("");
    setTxStatus("");

    if (!FACTORY_ADDRESS) {
      setError("Missing VITE_FACTORY_ADDRESS in frontend .env");
      return;
    }

    try {
      setLoading(true);
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const factory = new Contract(FACTORY_ADDRESS, TokenFactoryJson.abi, signer);

      const tx = await factory.createToken(form.name, form.symbol.toUpperCase());
      setTxStatus("Waiting for confirmation...");
      const receipt = await tx.wait();

      const iface = new Interface(TokenFactoryJson.abi);
      let tokenAddress = "";
      let curveAddress = "";

      for (const log of receipt.logs) {
        try {
          const parsed = iface.parseLog(log);
          if (parsed && parsed.name === "TokenCreated") {
            tokenAddress = parsed.args.token;
            curveAddress = parsed.args.curve;
            break;
          }
        } catch (err) {
          // ignore non-matching logs
        }
      }

      if (!tokenAddress || !curveAddress) {
        throw new Error("TokenCreated event not found");
      }

      const res = await fetch(`${API_URL}/api/tokens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          creator: wallet,
          tokenAddress,
          curveAddress,
          txHash: receipt.hash
        })
      });

      if (!res.ok) throw new Error("Failed to save token metadata");
      const saved = await res.json();
      try {
        const curve = new Contract(curveAddress, BondingCurveJson.abi, readProvider);
        const price = await curve.getPrice();
        await recordHistory(saved.id, Number(ethers.formatEther(price)), 0, "init");
      } catch (err) {
        // ignore history failure
      }
      setForm({ name: "", symbol: "", description: "", imageUrl: "" });
      await fetchTokens();
      setTrade((prev) => ({ ...prev, tokenId: saved.id }));
      setTxStatus("Token created on-chain.");
    } catch (err) {
      setError(err.message || "Create failed");
    } finally {
      setLoading(false);
    }
  }

  async function ensureAllowance(token, signer, amountWei) {
    const pump = new Contract(token.tokenAddress, PumpTokenJson.abi, signer);
    const allowance = await pump.allowance(await signer.getAddress(), token.curveAddress);
    if (allowance >= amountWei) return;
    const tx = await pump.approve(token.curveAddress, amountWei);
    setTxStatus("Approving token spend...");
    await tx.wait();
  }

  async function recordHistory(tokenId, price, amount, side) {
    await fetch(`${API_URL}/api/tokens/${tokenId}/history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price, amount, side })
    });
  }

  async function buyToken(token, amount) {
    setError("");
    setTxStatus("");
    try {
      if (token.launched) throw new Error("Bonding curve ended. Trade on PCS.");
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const curve = new Contract(token.curveAddress, BondingCurveJson.abi, signer);
      const amountWei = ethers.parseUnits(amount.toString(), TOKEN_DECIMALS);
      const cost = await curve.getCost(amountWei);
      const tx = await curve.buy(amountWei, { value: cost });
      setTxStatus("Buying tokens...");
      await tx.wait();
      const newPrice = await curve.getPrice();
      await recordHistory(token.id, Number(ethers.formatEther(newPrice)), amount, "buy");
      setTxStatus("Buy confirmed.");
      await fetchTokens();
    } catch (err) {
      setError(err.message || "Buy failed");
    }
  }

  async function sellToken(token, amount) {
    setError("");
    setTxStatus("");
    try {
      if (token.launched) throw new Error("Bonding curve ended. Trade on PCS.");
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const curve = new Contract(token.curveAddress, BondingCurveJson.abi, signer);
      const amountWei = ethers.parseUnits(amount.toString(), TOKEN_DECIMALS);
      await ensureAllowance(token, signer, amountWei);
      const tx = await curve.sell(amountWei);
      setTxStatus("Selling tokens...");
      await tx.wait();
      const newPrice = await curve.getPrice();
      await recordHistory(token.id, Number(ethers.formatEther(newPrice)), amount, "sell");
      setTxStatus("Sell confirmed.");
      await fetchTokens();
    } catch (err) {
      setError(err.message || "Sell failed");
    }
  }

  const selectedToken = tokens.find((token) => token.id === trade.tokenId);

  return (
    <div className="app">
      <header className="hero">
        <div>
          <p className="eyebrow">PF on Loop</p>
          <h1>Launch & trade meme coins on BSC Testnet</h1>
          <p className="subtext">
            Real on-chain bonding curve with a React frontend and Node backend.
          </p>
          <p className="subtext">Factory: {FACTORY_ADDRESS || "Not set"}</p>
        </div>
        <div className="wallet-card">
          <div className="wallet-row">
            <span>Wallet</span>
            <strong>{wallet ? `${wallet.slice(0, 6)}...${wallet.slice(-4)}` : "Not connected"}</strong>
          </div>
          <div className={`status ${isOnBscTestnet ? "ok" : "warn"}`}>
            {isOnBscTestnet ? "BSC Testnet" : "Wrong network"}
          </div>
          <div className="wallet-actions">
            <button onClick={connectWallet} className="primary">Connect Wallet</button>
            <button onClick={switchToBscTestnet} className="ghost">Switch Network</button>
          </div>
        </div>
      </header>

      {error && <div className="error">{error}</div>}
      {txStatus && <div className="notice">{txStatus}</div>}

      <section className="grid">
        <div className="panel">
          <h2>Create Token</h2>
          <form onSubmit={createToken} className="form">
            <input
              placeholder="Token name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
            <input
              placeholder="Symbol"
              value={form.symbol}
              onChange={(e) => setForm({ ...form, symbol: e.target.value.toUpperCase() })}
              required
            />
            <input
              placeholder="Image URL"
              value={form.imageUrl}
              onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
            />
            <textarea
              placeholder="Description"
              rows="3"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            <button className="primary" type="submit" disabled={!wallet || loading}>
              Launch Token (1B Supply)
            </button>
            {!wallet && <p className="hint">Connect wallet to create a token.</p>}
          </form>
        </div>

        <div className="panel">
          <h2>Quick Trade</h2>
          <div className="form">
            <select
              value={trade.tokenId}
              onChange={(e) => setTrade({ ...trade, tokenId: e.target.value })}
            >
              <option value="">Select token</option>
              {tokens.map((token) => (
                <option key={token.id} value={token.id}>
                  {token.symbol} - {token.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              step="1"
              placeholder="Amount (whole tokens)"
              value={trade.amount}
              onChange={(e) => setTrade({ ...trade, amount: e.target.value })}
            />
            <div className="row">
              <button
                className="primary"
                onClick={() => selectedToken && buyToken(selectedToken, Number(trade.amount))}
                disabled={!wallet || !selectedToken || !trade.amount}
              >
                Buy
              </button>
              <button
                className="ghost"
                onClick={() => selectedToken && sellToken(selectedToken, Number(trade.amount))}
                disabled={!wallet || !selectedToken || !trade.amount}
              >
                Sell
              </button>
            </div>
            <p className="hint">Sell requires a one-time approval. Trades are on-chain.</p>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Live Tokens</h2>
          <button className="ghost" onClick={fetchTokens} disabled={loading}>
            Refresh
          </button>
        </div>
        {loading && <p>Loading...</p>}
        <div className="tokens">
          {tokens.map((token) => (
            <div className="token" key={token.id}>
              <div>
                <div className="token-title">
                  <span>{token.symbol}</span>
                  <strong>{token.name}</strong>
                </div>
                <p className="token-desc">{token.description || "No description"}</p>
                <div className="meta">
                  <span>Supply: 1,000,000,000</span>
                  <span>Price: {token.price?.toFixed?.(6) ?? "0.000000"} tBNB</span>
                  <span>
                    MCAP: {token.marketCap?.toFixed?.(2) ?? "0.00"} tBNB /{" "}
                    {token.mcapThreshold?.toFixed?.(0) ?? "100000"} tBNB
                  </span>
                  <span>Token: {token.tokenAddress.slice(0, 6)}...{token.tokenAddress.slice(-4)}</span>
                </div>
              </div>
              <div className="token-actions">
                <PriceChart history={token.history || []} />
                {token.launched ? (
                  <div className="badge">Listed on PCS</div>
                ) : (
                  <div className="progress">
                    <div className="progress-bar">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${Math.min(
                            100,
                            (token.marketCap / (token.mcapThreshold || 1)) * 100
                          ).toFixed(1)}%`
                        }}
                      />
                    </div>
                    <span>
                      {Math.min(
                        100,
                        (token.marketCap / (token.mcapThreshold || 1)) * 100
                      ).toFixed(1)}
                      % to PCS
                    </span>
                  </div>
                )}
                <button className="primary" onClick={() => buyToken(token, 1)} disabled={token.launched}>
                  Buy 1
                </button>
                <button className="ghost" onClick={() => sellToken(token, 1)} disabled={token.launched}>
                  Sell 1
                </button>
              </div>
            </div>
          ))}
          {!tokens.length && <p>No tokens yet. Create one to get started.</p>}
        </div>
      </section>

      <footer className="footer">
        <p>Backend API: {API_URL}</p>
        <p>On-chain bonding curve. Metadata + price history stored in backend.</p>
      </footer>
    </div>
  );
}

export default App;
