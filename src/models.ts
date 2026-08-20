import { Schema, model, Types } from 'mongoose';

export type Role = 'admin' | 'customer';
export type OrderStatus = 'Pending' | 'Confirmed' | 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled';

const timestamps = true;

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['admin', 'customer'], default: 'customer', index: true },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps });

const categorySchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  normalizedName: { type: String, required: true },
  parent: { type: Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
  isActive: { type: Boolean, default: true }
}, { timestamps });
categorySchema.index({ parent: 1, normalizedName: 1 }, { unique: true });

const productSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 200, index: true },
  sku: { type: String, required: true, unique: true, uppercase: true, trim: true },
  description: { type: String, default: '' },
  price: { type: Number, required: true, min: 0 },
  salePrice: { type: Number, min: 0 },
  stock: { type: Number, required: true, min: 0, default: 0 },
  category: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true }
}, { timestamps });
productSchema.index({ name: 'text', description: 'text', sku: 'text' });
productSchema.index({ price: 1, salePrice: 1 });

const orderItemSchema = new Schema({
  product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  sku: { type: String, required: true },
  unitPrice: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 1 },
  lineTotal: { type: Number, required: true, min: 0 }
}, { _id: false });

const orderSchema = new Schema({
  customer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  items: { type: [orderItemSchema], required: true },
  subtotal: { type: Number, required: true, min: 0 },
  total: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'], default: 'Pending', index: true }
}, { timestamps });
orderSchema.index({ createdAt: -1 });

export const User = model('User', userSchema);
export const Category = model('Category', categorySchema);
export const Product = model('Product', productSchema);
export const Order = model('Order', orderSchema);
export { Types };
