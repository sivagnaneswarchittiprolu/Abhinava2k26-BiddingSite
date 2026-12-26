import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    teamId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    teamName: {
      type: String,
      required: true,
      trim: true,
    },
    leadName: {
      type: String,
      default: '',
      trim: true,
    },
    email: {
      type: String,
      default: '',
      trim: true,
    },
    phone: {
      type: String,
      default: '',
      trim: true,
    },
    isVerified: {
      type: Boolean,
      default: true,
      index: true,
    },
    verifiedBy: {
      type: String,
      default: '',
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    role: {
      type: String,
      enum: ['MASTER', 'SUPER_ADMIN', 'AUCTIONEER', 'DISPLAY', 'PARTICIPANT'],
      required: true,
      default: 'PARTICIPANT',
    },
    passcodeHash: {
      type: String,
      required: true,
    },
    totalBudget: {
      type: Number,
      required: true,
      default: 20000,
      min: 0,
    },
    spentBudget: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    lockedBudget: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    wonProblems: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Problem',
      },
    ],
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

teamSchema.virtual('availableBudget').get(function () {
  return Math.max(0, this.totalBudget - this.spentBudget - this.lockedBudget);
});

teamSchema.methods.toSafeProfile = function () {
  return {
    _id: this._id,
    teamId: this.teamId,
    teamName: this.teamName,
    leadName: this.leadName || '',
    email: this.email || '',
    phone: this.phone || '',
    isVerified: this.isVerified !== false,
    verifiedBy: this.verifiedBy || '',
    verifiedAt: this.verifiedAt || null,
    role: this.role,
    totalBudget: this.totalBudget,
    spentBudget: this.spentBudget,
    lockedBudget: this.lockedBudget,
    availableBudget: Math.max(0, this.totalBudget - this.spentBudget - this.lockedBudget),
    wonProblems: this.wonProblems,
  };
};

export const Team = mongoose.model('Team', teamSchema);
