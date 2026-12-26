import mongoose from 'mongoose';

const reserveRequestSchema = new mongoose.Schema(
  {
    problem: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Problem',
      required: true,
      index: true,
    },
    problemId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    requestedByTeam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      required: true,
      index: true,
    },
    teamId: {
      type: String,
      required: true,
      uppercase: true,
    },
    teamName: {
      type: String,
      required: true,
    },
    reason: {
      type: String,
      default: '',
      trim: true,
      maxlength: 240,
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    reviewedBy: {
      type: String,
      default: '',
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewNote: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

reserveRequestSchema.index({ problemId: 1, teamId: 1, status: 1 });

export const ReserveRequest = mongoose.model('ReserveRequest', reserveRequestSchema);
