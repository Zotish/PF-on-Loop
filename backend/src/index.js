import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { nanoid } from "nanoid";

const app = express();
const PORT = process.env.PORT || 4000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, "../data/db.json");

app.use(cors());
app.use(express.json());

function loadData() {
  if (!fs.existsSync(DATA_PATH)) {
    return { tokens: [] };
  }
  const raw = fs.readFileSync(DATA_PATH, "utf-8");
  return JSON.parse(raw || "{\"tokens\":[]}");
}

function saveData(data) {
  fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
}


app.get("/api/health", (_req, res) => {
  res.json({ ok: true, network: "bsc-testnet", timestamp: new Date().toISOString() });
});

app.get("/api/tokens", (_req, res) => {
  const data = loadData();
  res.json(data.tokens);
});

app.post("/api/tokens", (req, res) => {
  const { name, symbol, description, imageUrl, creator, tokenAddress, curveAddress, txHash } = req.body;

  if (!name || !symbol || !tokenAddress || !curveAddress) {
    return res.status(400).json({ error: "Missing fields" });
  }

  const data = loadData();
  const token = {
    id: nanoid(8),
    name,
    symbol,
    description: description || "",
    imageUrl: imageUrl || "",
    creator: creator || "anonymous",
    tokenAddress,
    curveAddress,
    txHash: txHash || "",
    history: [],
    createdAt: new Date().toISOString()
  };

  data.tokens.unshift(token);
  saveData(data);

  res.status(201).json(token);
});

app.get("/api/tokens/:id/history", (req, res) => {
  const data = loadData();
  const token = data.tokens.find((t) => t.id === req.params.id);
  if (!token) return res.status(404).json({ error: "Token not found" });
  res.json(token.history || []);
});

app.post("/api/tokens/:id/history", (req, res) => {
  const data = loadData();
  const token = data.tokens.find((t) => t.id === req.params.id);
  if (!token) return res.status(404).json({ error: "Token not found" });
  const { price, amount, side } = req.body;
  if (typeof price !== "number") return res.status(400).json({ error: "Invalid price" });
  if (!token.history) token.history = [];
  token.history.push({
    price,
    amount: typeof amount === "number" ? amount : 0,
    side: side || "trade",
    time: new Date().toISOString()
  });
  token.history = token.history.slice(-100);
  saveData(data);
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});
