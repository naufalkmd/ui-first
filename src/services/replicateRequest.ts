import { DEFAULT_REPLICATE_MODEL } from '../constants';

export const DEFAULT_MODEL_VERSION = DEFAULT_REPLICATE_MODEL;

export function buildReplicatePredictionRequest(args: {
  model: string;
  prompt: string;
  referenceImage?: string;
}): {
  version: string;
  input: {
    prompt: string;
    image?: string;
  };
} {
  return {
    // Replicate's predictions.create HTTP API expects the model identifier in the
    // `version` field, even for official models like `owner/name`.
    version: args.model.trim() || DEFAULT_MODEL_VERSION,
    input: {
      prompt: args.prompt,
      image: args.referenceImage,
    },
  };
}
