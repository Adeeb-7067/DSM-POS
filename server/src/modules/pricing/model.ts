import mongoose from 'mongoose';

const priceListSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    type: { type: String, enum: ['branch', 'channel', 'customerGroup', 'customer'], required: true },
    targetIds: { type: [String], default: [] },
    pricesIncludeTax: { type: Boolean, default: true },
    validFrom: { type: Date, default: null },
    validTo: { type: Date, default: null },
    active: { type: Boolean, default: true },
    version: { type: Number, default: 1 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

const priceListItemSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    priceListId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    minQty: { type: Number, required: true, default: 1 },
    pricePaise: { type: Number, required: true },
  },
  { timestamps: true },
);

priceListItemSchema.index({ priceListId: 1, stockItemId: 1, minQty: 1 }, { unique: true });

export interface PriceListDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  name: string;
  type: 'branch' | 'channel' | 'customerGroup' | 'customer';
  targetIds: string[];
  pricesIncludeTax: boolean;
  validFrom: Date | null;
  validTo: Date | null;
  active: boolean;
}

export interface PriceListItemDoc {
  _id: mongoose.Types.ObjectId;
  priceListId: mongoose.Types.ObjectId;
  stockItemId: mongoose.Types.ObjectId;
  minQty: number;
  pricePaise: number;
}

export const PriceList = (mongoose.models.PriceList ??
  mongoose.model<PriceListDoc>('PriceList', priceListSchema)) as mongoose.Model<PriceListDoc>;

export const PriceListItem = (mongoose.models.PriceListItem ??
  mongoose.model<PriceListItemDoc>('PriceListItem', priceListItemSchema)) as mongoose.Model<PriceListItemDoc>;
