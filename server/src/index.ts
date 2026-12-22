import { runGenieAgent } from './agent';
import 'dotenv/config';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { User } from '@prisma/client';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { getCityCoords, prisma, publicUser } from './lib';
import { createTwiggyMcpServer } from './mcp';
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from './services';

const app = express();
app.use(cors());
app.use(express.json());

interface AuthRequest extends Request {
  user?: User;
}

async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Missing Bearer token.' });
    return;
  }
  const user = await prisma.user.findUnique({ where: { token } });
  if (!user) {
    res.status(401).json({ error: 'Invalid Bearer token.' });
    return;
  }
  req.user = user;
  next();
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'twiggy-genie-api' });
});

// Required automated evaluation contract
app.post('/api/eval/token', async (req, res) => {
  try {
    const { diet = 'veg', allergens = [], city = 'Bengaluru', budget = 500 } =
      req.body || {};
    const coords = getCityCoords(city);
    const token = uuidv4();
    const user = await prisma.user.create({
      data: {
        email: `eval-${token}@twiggy.local`,
        passwordHash: await bcrypt.hash(uuidv4(), 8),
        name: 'Eval User',
        city,
        address: `Central Hub, ${city}`,
        lat: coords.lat,
        lng: coords.lng,
        diet: String(diet).toLowerCase(),
        allergens: Array.isArray(allergens) ? allergens.map(String) : [],
        budget: Number(budget) || 500,
        token,
      },
    });
    res.status(201).json({ token: user.token, user: publicUser(user) });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Standard Auth & Profile
app.post('/api/auth/signup', async (req, res) => {
  try {
    const {
      email,
      password,
      name = 'Twiggy User',
      city = 'Bengaluru',
      address,
      diet = 'veg',
      allergens = [],
      budget = 500,
    } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'email and password are required.' });
      return;
    }
    const coords = getCityCoords(city);
    const user = await prisma.user.create({
      data: {
        email: String(email).toLowerCase(),
        passwordHash: await bcrypt.hash(String(password), 10),
        name,
        city,
        address: address || `MG Road, ${city}`,
        lat: coords.lat,
        lng: coords.lng,
        diet: String(diet).toLowerCase(),
        allergens: Array.isArray(allergens) ? allergens.map(String) : [],
        budget: Number(budget) || 500,
        token: uuidv4(),
      },
    });
    res.status(201).json({ token: user.token, user: publicUser(user) });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  const user = await prisma.user.findUnique({
    where: { email: String(email || '').toLowerCase() },
  });
  if (!user || !(await bcrypt.compare(String(password || ''), user.passwordHash))) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }
  res.json({ token: user.token, user: publicUser(user) });
});

app.get('/api/profile', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: publicUser(req.user!) });
});

app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
  const { city, address, diet, allergens, budget } = req.body || {};
  const nextCity = city ?? req.user!.city;
  const coords = getCityCoords(nextCity);
  const updated = await prisma.user.update({
    where: { id: req.user!.id },
    data: {
      city: nextCity,
      address: address ?? req.user!.address,
      lat: coords.lat,
      lng: coords.lng,
      diet: diet ? String(diet).toLowerCase() : req.user!.diet,
      allergens: Array.isArray(allergens) ? allergens.map(String) : req.user!.allergens,
      budget: budget !== undefined ? Number(budget) : req.user!.budget,
    },
  });
  res.json({ user: publicUser(updated) });
});

// Commerce REST routes (same logic & guardrails as MCP)
app.get('/api/restaurants', requireAuth, async (req: AuthRequest, res) => {
  const data = await searchRestaurants(req.user!, {
    city: req.query.city as string | undefined,
    cuisine: req.query.cuisine as string | undefined,
    veg_only: req.query.veg === 'true',
    max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
    min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
    max_eta: req.query.max_eta ? Number(req.query.max_eta) : undefined,
    open_only: req.query.open_only === 'true',
  });
  res.json(data);
});

app.get('/api/restaurants/:id/menu', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await getMenu(req.user!, {
      restaurant_id: req.params.id,
      max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
      min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
      max_spice: req.query.max_spice ? Number(req.query.max_spice) : undefined,
      include_restricted: req.query.include_restricted === 'true',
    });
    res.json(data);
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/cart', requireAuth, async (req: AuthRequest, res) => {
  res.json(await viewCart(req.user!));
});

app.post('/api/cart', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.json(await addToCart(req.user!, req.body));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/orders/preview', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.json(await previewOrder(req.user!));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.status(201).json(await placeOrder(req.user!, req.body));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/orders/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.json(await trackOrder(req.user!, { order_id: req.params.id }));
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/orders/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.json(await cancelOrder(req.user!, { order_id: req.params.id }));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
app.post('/api/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { messages = [] } = req.body || {};
    const result = await runGenieAgent(req.user!, messages);
    res.json(result);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Remote Streamable HTTP MCP endpoint at /mcp
app.all('/mcp', requireAuth, async (req: AuthRequest, res) => {
  const mcpServer = createTwiggyMcpServer(req.user!);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on('close', () => {
    transport.close().catch(() => {});
    mcpServer.close().catch(() => {});
  });
  await mcpServer.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`Twiggy Genie API + MCP running on http://localhost:${port}`);
});
