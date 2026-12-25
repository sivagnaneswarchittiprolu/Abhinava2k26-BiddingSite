import mongoose from 'mongoose';
import { DEFAULT_BID_SLABS } from '../utils/bidSlabs.js';

const bidSlabSchema = new mongoose.Schema(
  {
    minBid: { type: Number, required: true, min: 0 },
    maxBid: { type: Number, default: null },
    increment: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const auctionConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'GLOBAL',
      unique: true,
    },
    eventTitle: {
      type: String,
      default: 'Abhinava — ISTE VITB',
      trim: true,
    },
    totalBudget: {
      type: Number,
      required: true,
      default: 10000,
      min: 10,
    },
    baseBidAmount: {
      type: Number,
      required: true,
      default: 500,
      min: 1,
    },
    // Legacy flat fallback (used only if bidSlabs is empty)
    bidIncrement: {
      type: Number,
      required: true,
      default: 50,
      min: 1,
    },
    // IPL-style progressive bid increment slabs
    bidSlabs: {
      type: [bidSlabSchema],
      default: () => DEFAULT_BID_SLABS.map((s) => ({ ...s })),
    },
    timerSeconds: {
      type: Number,
      required: true,
      default: 15,
      min: 5,
      max: 600,
    },
    timerMode: {
      type: String,
      enum: ['anti_snipe', 'full_reset'],
      default: 'anti_snipe',
    },
    bidExtensionSeconds: {
      type: Number,
      default: 8,
      min: 3,
      max: 120,
    },
    requireAuctioneerConfirmation: {
      type: Boolean,
      default: true,
    },
    // Single-round auction: every team can bid freely and win max 2 problem statements
    maxProblemsPerTeam: {
      type: Number,
      default: 2,
      min: 1,
      max: 2,
    },
    // Automation controls
    autoPilotEnabled: {
      type: Boolean,
      default: false,
    },
    interLotCooldownSeconds: {
      type: Number,
      default: 10,
      min: 3,
      max: 120,
    },
    autoCloseOnAllIgnored: {
      type: Boolean,
      default: true,
    },
    nextLotAt: {
      type: Date,
      default: null,
    },
    rulesLocked: {
      type: Boolean,
      default: false,
    },
    activeProblemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Problem',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export const AuctionConfig = mongoose.model('AuctionConfig', auctionConfigSchema);

export async function getOrCreateConfig(session = null) {
  let config = await AuctionConfig.findOne({ key: 'GLOBAL' }).session(session);
  if (!config) {
    const [created] = await AuctionConfig.create(
      [
        {
          key: 'GLOBAL',
          totalBudget: Number(process.env.DEFAULT_TOTAL_BUDGET || 10000),
          baseBidAmount: Number(process.env.DEFAULT_BASE_BID || 500),
          bidIncrement: DEFAULT_BID_SLABS[0].increment,
          bidSlabs: DEFAULT_BID_SLABS.map((s) => ({ ...s })),
          maxProblemsPerTeam: 2,
        },
      ],
      { session }
    );
    config = created;
  } else if (!Array.isArray(config.bidSlabs) || config.bidSlabs.length === 0) {
    config.bidSlabs = DEFAULT_BID_SLABS.map((s) => ({ ...s }));
    await config.save({ session });
  }
  return config;
}
