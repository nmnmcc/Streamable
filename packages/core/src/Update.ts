const TypeId = Symbol.for("streamable/Update");

export interface Update<State> {
  readonly [TypeId]: typeof TypeId;
  readonly label: string | undefined;
  readonly reduce: (state: State) => State;
}

export interface Options {
  readonly label?: string;
}

export interface Lens<Whole, Part> {
  readonly get: (whole: Whole) => Part;
  readonly set: (whole: Whole, part: Part) => Whole;
}

export interface Maker<State> {
  readonly modify: (
    reduce: (state: State) => State,
    options?: Options,
  ) => Update<State>;
  readonly set: (state: State, options?: Options) => Update<State>;
  readonly none: (options?: Options) => Update<State>;
  readonly batch: (
    updates: ReadonlyArray<Update<State>>,
    options?: Options,
  ) => Update<State>;
  readonly focus: <Part>(
    lens: Lens<State, Part>,
    update: Update<Part>,
    options?: Options,
  ) => Update<State>;
}

export const modify = <State>(
  reduce: (state: State) => State,
  options: Options = {},
): Update<State> => {
  const update: Update<State> = {
    [TypeId]: TypeId,
    label: options.label,
    reduce,
  };
  return Object.freeze(update);
};

export const set = <State>(
  state: State,
  options: Options = {},
): Update<State> => modify(() => state, options);

export const none = <State>(options: Options = {}): Update<State> =>
  modify((state) => state, options);

export const batch = <State>(
  updates: ReadonlyArray<Update<State>>,
  options: Options = {},
): Update<State> =>
  modify(
    (initial) =>
      updates.reduce((state, update) => update.reduce(state), initial),
    options,
  );

export const focus = <Whole, Part>(
  lens: Lens<Whole, Part>,
  update: Update<Part>,
  options: Options = {},
): Update<Whole> =>
  modify(
    (whole) => lens.set(whole, update.reduce(lens.get(whole))),
    options.label === undefined && update.label !== undefined
      ? { label: update.label }
      : options,
  );

export const isUpdate = (value: unknown): value is Update<unknown> =>
  typeof value === "object" &&
  value !== null &&
  TypeId in value &&
  (value as { readonly [TypeId]: unknown })[TypeId] === TypeId;

export const maker = <State>(): Maker<State> =>
  Object.freeze({
    modify: (reduce: (state: State) => State, options: Options = {}) =>
      modify(reduce, options),
    set: (state: State, options: Options = {}) => set(state, options),
    none: (options: Options = {}) => none<State>(options),
    batch: (updates: ReadonlyArray<Update<State>>, options: Options = {}) =>
      batch(updates, options),
    focus: <Part>(
      lens: Lens<State, Part>,
      update: Update<Part>,
      options: Options = {},
    ) => focus(lens, update, options),
  });
