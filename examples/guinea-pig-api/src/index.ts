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

// Create an order
app.post('/v1/orders', (req: Request<{}, {}, CreateOrderInput>, res: Response) => {
  const body = req.body ?? ({} as CreateOrderInput);

  // Control case: regular 422 validation error (Kestrel should ignore this)
  if (
    typeof body.customer_email !== 'string' ||
    !body.customer_email.includes('@') ||
    !Array.isArray(body.items) ||
    body.items.length === 0
  ) {
    res.status(422).json({ error: 'Invalid customer_email or empty items' });
    return;
  }

  // Validate products & compute subtotal in cents
  let totalCents = 0;
  const resolvedItems: { product: Product; quantity: number }[] = [];

  for (const item of body.items) {
    const product = products.find((p) => p.sku === item.sku);
    if (!product || typeof item.quantity !== 'number' || item.quantity <= 0) {
      res.status(422).json({ error: `Invalid item or quantity: ${item.sku}` });
      return;
    }
    if (product.stock < item.quantity) {
      res.status(422).json({ error: `Insufficient stock for ${item.sku}` });
      return;
    }
    totalCents += Math.round(product.price * 100) * item.quantity;
    resolvedItems.push({ product, quantity: item.quantity });
  }

  // Bug #1 (Unhandled Null 500): crashes if shipping_address or postal_code is missing/null
  const normalizedPostalCode = body.shipping_address.postal_code.trim().toUpperCase();

  // Apply coupon
  if (body.coupon_code === 'FREE100') {
    totalCents = 0;
  }

  // Bug #2 (Zero-Dollar Math 500): BigInt division by zero when totalCents === 0 with split_count
  if (body.split_count !== undefined) {
    const splitAmountCents = Math.floor(totalCents / body.split_count);
    const _shareBps = (BigInt(splitAmountCents) * 10000n) / BigInt(totalCents);
    void _shareBps;
  }

  // Decrement inventory
  for (const { product, quantity } of resolvedItems) {
    product.stock -= quantity;
  }

  const createdOrder: Order = {
    id: `ord_${nextOrderId++}`,
    customer_email: body.customer_email,
    items: body.items,
    coupon_code: body.coupon_code,
    split_count: body.split_count,
    shipping_address: {
      city: body.shipping_address.city,
      postal_code: normalizedPostalCode,
    },
    total: totalCents / 100,
    status: 'confirmed',
  };

  orders.push(createdOrder);
  res.status(201).json(createdOrder);
});

// Get order from id
app.get('/v1/orders/:id', (req: Request, res: Response) => {
  // Attempt to find the order
  const order = orders.find((o) => o.id === req.params.id);

  // Return a 404 if not found
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  // Return 200 if found
  res.status(200).json({
    ...order,
    total: order.total.toFixed(2),
  });
});

// Delete order by id
app.post('/v1/orders/:id/cancel', (req: Request, res: Response) => {
  // Try to find order
  const order = orders.find((o) => o.id === req.params.id);

  // Throw 404 if not found
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  // Update status, and decrease stock
  order.status = 'cancelled';
  for (const item of order.items) {
    const product = products.find((p) => p.sku === item.sku);
    if (product) {
      product.stock += item.quantity;
    }
  }

  res.status(200).json(order);
});

// JSON error handler so unhandled crashes return 500 JSON instead of HTML
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[guinea-pig-api] Unhandled error:', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

// Listen on the port set to 3000
app.listen(port, () => {
  console.log(`Server listening at http://localhost:${port}`);
});
