import { Effect } from "effect";
import type { Update } from "./Update.js";

export interface Match<State, Success, Failure> {
  readonly onSuccess: (value: Success) => Update<State>;
  readonly onFailure: (error: Failure) => Update<State>;
}

export const toUpdate = <State, Success, Failure, Requirements>(
  effect: Effect.Effect<Success, Failure, Requirements>,
  match: Match<State, Success, Failure>,
): Effect.Effect<Update<State>, never, Requirements> =>
  effect.pipe(
    Effect.match({
      onFailure: match.onFailure,
      onSuccess: match.onSuccess,
    }),
  );
