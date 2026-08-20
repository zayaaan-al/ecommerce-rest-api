import express, { Request } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Category, Order, Product, User, Types, OrderStatus } from './models';
import { AppError, asyncHandler, errorHandler, notFound, pagination, validate } from './shared';
import { authorize, comparePassword, hashPassword, protect, signToken } from './auth';

const idSchema = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') });
const registerSchema = z.object({ name: z.string().min(2), email: z.string().email(), password: z.string().min(8) });
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const categorySchema = z.object({ name: z.string().min(1).max(100), parent: z.string().nullable().optional(), isActive: z.boolean().optional() });
const productFields = { name: z.string().min(1), sku: z.string().min(1), description: z.string().optional(), price: z.number().nonnegative(), salePrice: z.number().nonnegative().optional(), stock: z.number().int().nonnegative(), category: z.string().regex(/^[a-f\d]{24}$/i), status: z.enum(['active', 'inactive']).optional() };
const productSchema = z.object(productFields).refine(v => v.salePrice === undefined || v.salePrice <= v.price, { message: 'salePrice cannot exceed price', path: ['salePrice'] });
const productUpdateSchema = z.object(productFields).partial().refine(v => v.salePrice === undefined || v.price === undefined || v.salePrice <= v.price, { message: 'salePrice cannot exceed price', path: ['salePrice'] });
const categoryUpdateSchema = categorySchema.partial();
const listSchema = z.object({ page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(100).default(20), search: z.string().optional(), category: z.string().regex(/^[a-f\d]{24}$/i).optional(), minPrice: z.coerce.number().nonnegative().optional(), maxPrice: z.coerce.number().nonnegative().optional(), sort: z.enum(['newest', 'price_asc', 'price_desc', 'name_asc', 'name_desc']).default('newest') }).refine(v => v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice, { message: 'minPrice cannot exceed maxPrice' });
const orderSchema = z.object({ items: z.array(z.object({ productId: z.string().regex(/^[a-f\d]{24}$/i), quantity: z.number().int().positive() })).min(1) });
const statusSchema = z.object({ status: z.enum(['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']) });

const descendantIds = async (root: string) => {
  const ids = [new Types.ObjectId(root)];
  let frontier = [root];
  const visited = new Set([root]);
  while (frontier.length) {
    const children = await Category.find({ parent: { $in: frontier.map(id => new Types.ObjectId(id)) } }).select('_id').lean();
    const next: string[] = [];
    for (const child of children) if (!visited.has(child._id.toString())) { visited.add(child._id.toString()); ids.push(child._id); next.push(child._id.toString()); }
    frontier = next;
  }
  return ids;
};

const assertCategoryParent = async (categoryId: string | undefined, parent: string | null | undefined) => {
  if (!parent) return;
  const parentDoc = await Category.findById(parent);
  if (!parentDoc) throw new AppError('Parent category not found', 404);
  if (categoryId && parent === categoryId) throw new AppError('A category cannot be its own parent', 400);
  if (categoryId) {
    let cursor: string | null = parent;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      if (cursor === categoryId) throw new AppError('Circular category relationship detected', 400);
      const item: { parent?: Types.ObjectId | null } | null = await Category.findById(cursor).select('parent').lean();
      cursor = item?.parent?.toString() ?? null;
    }
  }
};

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(morgan('combined'));
app.get('/health', (_req, res) => res.json({ success: true, data: { status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' } }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const api = express.Router();

api.post('/auth/register', authLimiter, validate(registerSchema), asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;
  const user = await User.create({ name, email: email.toLowerCase(), passwordHash: await hashPassword(password) });
  const token = signToken({ id: user.id, role: user.role });
  res.status(201).json({ success: true, data: { token, user: { id: user.id, name: user.name, email: user.email, role: user.role, isActive: user.isActive } } });
}));
api.post('/auth/login', authLimiter, validate(loginSchema), asyncHandler(async (req, res) => {
  const user = await User.findOne({ email: req.body.email.toLowerCase() }).select('+passwordHash');
  if (!user || !(await comparePassword(req.body.password, user.passwordHash)) || !user.isActive) throw new AppError('Invalid credentials', 401);
  res.json({ success: true, data: { token: signToken({ id: user.id, role: user.role }), user: { id: user.id, name: user.name, email: user.email, role: user.role, isActive: user.isActive } } });
}));
api.get('/users/me', protect, asyncHandler(async (req, res) => res.json({ success: true, data: await User.findById(req.user!.id).select('-passwordHash') })));
api.patch('/users/me', protect, validate(z.object({ name: z.string().min(2).optional() })), asyncHandler(async (req, res) => res.json({ success: true, data: await User.findByIdAndUpdate(req.user!.id, { $set: req.body }, { new: true }).select('-passwordHash') })));
api.get('/admin/users', protect, authorize('admin'), validate(z.object({ page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(100).default(20) }), 'query'), asyncHandler(async (req, res) => { const { page, limit } = req.query as any; const p = pagination(page, limit); const [data, total] = await Promise.all([User.find().select('-passwordHash').sort({ createdAt: -1 }).skip(p.skip).limit(p.limit), User.countDocuments()]); res.json({ success: true, data, meta: { page, limit, total, pages: Math.ceil(total / limit) } }); }));
api.patch('/admin/users/:id/status', protect, authorize('admin'), validate(idSchema, 'params'), validate(z.object({ isActive: z.boolean() })), asyncHandler(async (req, res) => { if (req.params.id === req.user!.id && !req.body.isActive) throw new AppError('An administrator cannot deactivate their own account', 400); const user = await User.findByIdAndUpdate(req.params.id, { isActive: req.body.isActive }, { new: true }).select('-passwordHash'); if (!user) throw new AppError('User not found', 404); res.json({ success: true, data: user }); }));

api.post('/categories', protect, authorize('admin'), validate(categorySchema), asyncHandler(async (req, res) => { await assertCategoryParent(undefined, req.body.parent); const category = await Category.create({ ...req.body, normalizedName: req.body.name.trim().toLowerCase() }); res.status(201).json({ success: true, data: category }); }));
api.get('/categories', asyncHandler(async (_req, res) => res.json({ success: true, data: await Category.find().sort({ name: 1 }) })));
api.get('/categories/tree', asyncHandler(async (_req, res) => { const all = await Category.find().sort({ name: 1 }).lean(); const byParent = new Map<string, any[]>(); for (const c of all) { const key = c.parent?.toString() ?? 'root'; if (!byParent.has(key)) byParent.set(key, []); byParent.get(key)!.push({ ...c, children: [] }); } const build = (parent: string): any[] => (byParent.get(parent) ?? []).map(c => ({ ...c, children: build(c._id.toString()) })); res.json({ success: true, data: build('root') }); }));
api.patch('/categories/:id', protect, authorize('admin'), validate(idSchema, 'params'), validate(categoryUpdateSchema), asyncHandler(async (req, res) => { const categoryId = req.params.id as string; await assertCategoryParent(categoryId, req.body.parent); const category = await Category.findByIdAndUpdate(req.params.id, { ...req.body, ...(req.body.name ? { normalizedName: req.body.name.trim().toLowerCase() } : {}) }, { new: true, runValidators: true }); if (!category) throw new AppError('Category not found', 404); res.json({ success: true, data: category }); }));
api.delete('/categories/:id', protect, authorize('admin'), validate(idSchema, 'params'), asyncHandler(async (req, res) => { if (await Category.exists({ parent: req.params.id }) || await Product.exists({ category: req.params.id })) throw new AppError('Cannot delete a category with children or products', 409); const category = await Category.findByIdAndDelete(req.params.id); if (!category) throw new AppError('Category not found', 404); res.status(204).send(); }));

api.post('/products', protect, authorize('admin'), validate(productSchema), asyncHandler(async (req, res) => { if (!(await Category.exists({ _id: req.body.category, isActive: true }))) throw new AppError('Active category not found', 404); res.status(201).json({ success: true, data: await Product.create(req.body) }); }));
api.get('/products', validate(listSchema, 'query'), asyncHandler(async (req, res) => { const q = req.query as any; const filter: any = { status: 'active' }; if (q.search) filter.$text = { $search: q.search }; if (q.category) filter.category = { $in: await descendantIds(q.category) }; const effective = { $cond: [{ $gt: ['$salePrice', 0] }, '$salePrice', '$price'] }; if (q.minPrice !== undefined || q.maxPrice !== undefined) { filter.$expr = { $and: [...(q.minPrice !== undefined ? [{ $gte: [effective, q.minPrice] }] : []), ...(q.maxPrice !== undefined ? [{ $lte: [effective, q.maxPrice] }] : [])] }; } const sort: any = q.sort === 'price_asc' ? { price: 1 } : q.sort === 'price_desc' ? { price: -1 } : q.sort === 'name_asc' ? { name: 1 } : q.sort === 'name_desc' ? { name: -1 } : { createdAt: -1 }; const p = pagination(q.page, q.limit); const [data, total] = await Promise.all([Product.find(filter).populate('category', 'name').sort(sort).skip(p.skip).limit(p.limit), Product.countDocuments(filter)]); res.json({ success: true, data, meta: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) } }); }));
api.get('/products/:id', validate(idSchema, 'params'), asyncHandler(async (req, res) => { const product = await Product.findOne({ _id: req.params.id, status: 'active' }).populate('category', 'name'); if (!product) throw new AppError('Product not found', 404); res.json({ success: true, data: product }); }));
api.get('/admin/products', protect, authorize('admin'), asyncHandler(async (_req, res) => res.json({ success: true, data: await Product.find().populate('category', 'name').sort({ createdAt: -1 }) })));
api.patch('/admin/products/:id', protect, authorize('admin'), validate(idSchema, 'params'), validate(productUpdateSchema), asyncHandler(async (req, res) => { if (req.body.category && !(await Category.exists({ _id: req.body.category, isActive: true }))) throw new AppError('Active category not found', 404); const product = await Product.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true }); if (!product) throw new AppError('Product not found', 404); res.json({ success: true, data: product }); }));
api.delete('/admin/products/:id', protect, authorize('admin'), validate(idSchema, 'params'), asyncHandler(async (req, res) => { const p = await Product.findByIdAndDelete(req.params.id); if (!p) throw new AppError('Product not found', 404); res.status(204).send(); }));

const statuses: OrderStatus[] = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
const transitions: Record<OrderStatus, OrderStatus[]> = { Pending: ['Confirmed', 'Cancelled'], Confirmed: ['Processing', 'Cancelled'], Processing: ['Shipped', 'Cancelled'], Shipped: ['Delivered'], Delivered: [], Cancelled: [] };
api.post('/orders', protect, authorize('customer'), validate(orderSchema), asyncHandler(async (req, res) => { const session = await mongoose.startSession(); try { let created: any; await session.withTransaction(async () => { const ids = req.body.items.map((i: any) => i.productId); const products = await Product.find({ _id: { $in: ids }, status: 'active' }).session(session); const byId = new Map(products.map(p => [p.id, p])); const items: any[] = []; for (const input of req.body.items) { const product = byId.get(input.productId); if (!product || product.stock < input.quantity) throw new AppError(`Product unavailable or insufficient stock: ${input.productId}`, 409); const unitPrice = product.salePrice ?? product.price; items.push({ product: product._id, name: product.name, sku: product.sku, unitPrice, quantity: input.quantity, lineTotal: unitPrice * input.quantity }); const updated = await Product.updateOne({ _id: product._id, stock: { $gte: input.quantity } }, { $inc: { stock: -input.quantity } }, { session }); if (updated.modifiedCount !== 1) throw new AppError('Stock changed; please retry', 409); } const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0); [created] = await Order.create([{ customer: req.user!.id, items, subtotal, total: subtotal }], { session }); }); res.status(201).json({ success: true, data: created }); } finally { await session.endSession(); } }));
api.get('/orders', protect, asyncHandler(async (req, res) => { const filter = req.user!.role === 'admin' ? {} : { customer: req.user!.id }; res.json({ success: true, data: await Order.find(filter).populate('customer', 'name email').sort({ createdAt: -1 }) }); }));
api.get('/orders/:id', protect, validate(idSchema, 'params'), asyncHandler(async (req, res) => { const filter: any = { _id: req.params.id }; if (req.user!.role !== 'admin') filter.customer = req.user!.id; const order = await Order.findOne(filter).populate('customer', 'name email'); if (!order) throw new AppError('Order not found', 404); res.json({ success: true, data: order }); }));
api.patch('/admin/orders/:id/status', protect, authorize('admin'), validate(idSchema, 'params'), validate(statusSchema), asyncHandler(async (req, res) => { const order = await Order.findById(req.params.id); if (!order) throw new AppError('Order not found', 404); if (!transitions[order.status as OrderStatus].includes(req.body.status)) throw new AppError(`Invalid status transition from ${order.status} to ${req.body.status}`, 400); order.status = req.body.status; await order.save(); res.json({ success: true, data: order }); }));

app.use('/api/v1', api);
app.use(notFound);
app.use(errorHandler);
export default app;
