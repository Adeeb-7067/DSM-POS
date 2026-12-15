import mongoose from 'mongoose';

const mediaSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    mime: { type: String, required: true },
    bytes: { type: Buffer, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

export interface MediaDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  name: string;
  mime: string;
  bytes: Buffer;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
}

export const Media = (mongoose.models.Media ?? mongoose.model<MediaDoc>('Media', mediaSchema)) as mongoose.Model<MediaDoc>;

export function mediaUrl(id: string): string {
  return `/api/v1/media/${id}/file`;
}
