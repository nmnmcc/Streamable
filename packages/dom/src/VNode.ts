import type { Bindings, TargetLike } from "./Event.js";

export type Key = string | number;

export type AttributeValue = string | number | boolean | null | undefined;

export type Style = Readonly<Record<string, string | null | undefined>>;

export interface TextVNode {
  readonly _tag: "Text";
  readonly key: null;
  readonly value: string;
}

export interface ElementVNode {
  readonly _tag: "Element";
  readonly tag: string;
  readonly key: Key | null;
  readonly source: TargetLike<globalThis.Element> | null;
  readonly events: Bindings;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly style: Style;
  readonly children: ReadonlyArray<VNode>;
}

export type VNode = TextVNode | ElementVNode;
