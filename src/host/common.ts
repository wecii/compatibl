import type { ErrorCode } from '../shared/protocol';

export class HostError extends Error {
  constructor(public code: ErrorCode, message: string) {
    super(message);
  }
}
