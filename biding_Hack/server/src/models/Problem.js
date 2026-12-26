import mongoose from 'mongoose';

const problemSchema = new mongoose.Schema(
  {
    problemId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    displayName: {
      type: String,
      default: '',
      trim: true,
    },
    statement: {
      type: String,
      required: true,
      trim: true,
    },
    setLabel: {
      type: String,
      default: 'Set 1',
      trim: true,
      index: true,
    },
    position: {
      type: Number,
      default: 0,
    },
    domainTag: {
      type: String,
      default: 'General',
      trim: true,
    },
    difficulty: {
      type: String,
      enum: ['Gold', 'Silver', 'Bronze'],
      default: 'Gold',
      index: true,
    },
    // Inverted base pricing: Gold 500, Silver 1000, Bronze 1500
    basePrice: {
      type: Number,
      default: 500,
      min: 1,
    },
    pool: {
      type: String,
      enum: ['ACTIVE', 'RESERVE'],
      default: 'ACTIVE',
      index: true,
    },
    // Locked fields — stripped from public broadcasts; unlocked ONLY for winning team + admins
    realWorldScenario: {
      type: String,
      default: '',
    },
    researchGap: {
      type: String,
      default: '',
    },
    evaluationBaseline: {
      type: String,
      default: '',
    },
    baseBidOverride: {
      type: Number,
      default: null,
      min: 1,
    },
    order: {
      type: Number,
      default: 0,
      index: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'LIVE', 'AWAITING_CONFIRMATION', 'SOLD', 'UNSOLD'],
      default: 'PENDING',
      index: true,
    },
    roundNumber: {
      type: Number,
      default: 1,
    },
    currentBid: {
      type: Number,
      default: 0,
      min: 0,
    },
    leadingTeam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      default: null,
    },
    leadingTeamId: {
      type: String,
      default: null,
    },
    leadingTeamName: {
      type: String,
      default: null,
    },
    winningTeamId: {
      type: String,
      default: null,
    },
    winningTeamName: {
      type: String,
      default: null,
    },
    winningBid: {
      type: Number,
      default: 0,
    },
    ignoredTeams: {
      type: [String],
      default: [],
    },
    endsAt: {
      type: Date,
      default: null,
    },
    isPaused: {
      type: Boolean,
      default: false,
    },
    remainingMsOnPause: {
      type: Number,
      default: 0,
    },
    soldAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export const Problem = mongoose.model('Problem', problemSchema);
