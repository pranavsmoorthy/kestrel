import express, { NextFunction, Request, Response } from 'express';

const app = express();
const port = 3000;
const AUTH_TOKEN = 'kestrel-test-token';

// Middleware to parse JSON bodies
app.use(express.json());

// Bearer auth middleware for all /v1/* routes
app.use('/v1', (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (header !== `Bearer ${AUTH_TOKEN}`) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
});

// Product type
type Product = {
  sku: string;
  name: string;
  price: number;
  stock: number;
};

type OrderItem = {
  sku: string;
  quantity: number;
};

// Incoming payload for POST /v1/orders
type CreateOrderInput = {
  customer_email: string;
  items: OrderItem[];
  coupon_code?: string;
  split_count?: number;
  shipping_address: {
    city: string;
    postal_code: string;
  };
};

// Stored Order record
type Order = {
  id: string;
  customer_email: string;
  items: OrderItem[];
  coupon_code?: string;
  split_count?: number;
  shipping_address: {
    city: string;
    postal_code: string;
  };
  total: number;
  status: 'confirmed' | 'cancelled';
};

// Start with products in memory
const products: Product[] = [
  { sku: 'SKU-1', name: 'Widget Pro', price: 29.99, stock: 10 },
  { sku: 'SKU-2', name: 'Gadget Mini', price: 9.99, stock: 5 },
];

// Stored orders in memory
const orders: Order[] = [];
let nextOrderId = 1;

// Public health check
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok' });
});

// Returns the products
app.get('/v1/products', (_req: Request, res: Response) => {
  res.status(200).json({ products });
});

app.post('/v1/orders', (req: Request<{}, {}, Order>, res: Response) => { 
  const order: Order = req.body;

  orders.push(order);
  res.status(200).json(orders); 
});

app.get('/v1/orders/:id', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Not implemented' });
});

app.post('/v1/orders/:id/cancel', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Not implemented' });
});

// JSON error handler so unhandled crashes return clean 500 JSON instead of HTML
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[guinea-pig-api] Unhandled error:', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

app.listen(port, () => {
  console.log(`Server listening at http://localhost:${port}`);
});
