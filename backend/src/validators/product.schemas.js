const { z } = require('zod');
const { uuid, pagination } = require('./common.schemas');

const CATEGORIES = ['electronics', 'apparel', 'home', 'books', 'beauty', 'groceries'];

const text = (min, max) =>
  z.string().transform((s) => s.replace(/\u0000/g, '').trim()).pipe(z.string().min(min).max(max));

const productIdParamSchema = z.object({ id: uuid });

const listProductsQuerySchema = z.object({
  category: z.enum(CATEGORIES).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(24),
});

const pricePaise = z.number().int('must be whole paise').positive().max(10_000_000_00);
const stock = z.number().int().min(0).max(100_000);

/**
 * Product image: an https:// URL (no http:, javascript:, data:), or null /
 * empty string to remove it. The browser loads it with referrerPolicy
 * no-referrer and falls back to a category icon if it fails.
 */
const imageUrl = z
  .union([
    z.literal('').transform(() => null),
    z.null(),
    z
      .string()
      .trim()
      .max(500, 'must be at most 500 characters')
      .pipe(z.url({ protocol: /^https$/, error: 'must be an https:// image URL' }))
      .refine((u) => !/["'<>\s]/.test(u), 'contains invalid characters'),
  ]);

const createProductSchema = z.strictObject({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/, 'use 3–40 letters, digits or dashes'),
  name: text(2, 200),
  description: text(0, 2000).optional(),
  category: z.enum(CATEGORIES),
  pricePaise,
  stock,
  isActive: z.boolean().default(true),
  imageUrl: imageUrl.optional(),
});

// SKU is immutable (it identifies the product on past orders).
const updateProductSchema = z
  .strictObject({
    name: text(2, 200).optional(),
    description: text(0, 2000).optional(),
    category: z.enum(CATEGORIES).optional(),
    pricePaise: pricePaise.optional(),
    stock: stock.optional(),
    isActive: z.boolean().optional(),
    imageUrl: imageUrl.optional(),
  })
  .refine((b) => Object.keys(b).length > 0, 'Provide at least one field to update');

module.exports = { CATEGORIES, productIdParamSchema, listProductsQuerySchema, createProductSchema, updateProductSchema, imageUrl };
