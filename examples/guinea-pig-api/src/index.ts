import express, { Request, Response } from 'express';

const app = express();
const port = 3000;

// Middleware to parse JSON bodies
app.use(express.json());

// Define the product type
type Product = {
    name: String; 
    price: Number;
    stock: Number;
};

// Start with 2–3 products in memory
const products: Product[] = [
    { name: "SKU-1", price: 29.99, stock: 10 },
    { name: "SKU-2", price:  9.99, stock:  5}
];

// Returns status 200
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({ status: 'ok' });
});

// Returns the products
app.get('/v1/products', (req: Request, res: Response) => {
  res.status(200).json({ products: products });
});

app.post('/v1/orders', (req: Request, res: Response) => { res.status(200); });
app.get('/v1/orders/:id', (req: Request, res: Response) => { res.status(200); });
app.post('/v1/orders/:id/cancel', (req: Request, res: Response) => { res.status(200); });

app.listen(port, () => {
  console.log(`Server listening at http://localhost:${port}`);
});
