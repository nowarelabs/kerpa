// @kerpa/core
//
// Runtime base classes for the Kerpa framework. Build-time types and validation
// come from `@kerpa/content-mapper`; this package never parses `.template.html`
// and never imports a DOM implementation. Browsers provide the globals; tests
// install a DOM before importing this module.

export { BaseEvent, BaseUiEvent, validateEmits, type EventConstructor } from "./events.js";

export { BaseTemplate, type BindingOperation } from "./template.js";

export {
  BaseElement,
  type AttributeMap,
  type AttributeOptions,
  type AttributeType,
  type ElementConstructor,
  type ElementStatics,
  type EventHandler,
  type EventMap,
  type PropertyMap,
  type PropertyOptions,
} from "./element.js";

export { BaseComponent, BaseSection, BaseLayout, BasePage, BaseApp } from "./layers.js";

export {
  BaseEffect,
  FunctionEffect,
  BaseController,
  disposeAll,
  toEffect,
  type Attachment,
  type Dispose,
  type EffectLike,
} from "./effect.js";

export {
  BaseQuery,
  BaseSelector,
  BaseReader,
  BaseLoader,
  BaseWriter,
  BaseTransport,
  BaseCommand,
  BaseAction,
  BaseSetting,
  type CommandClass,
  type CommandContext,
  type CommandInput,
  type Concurrency,
  type EnsureOptions,
  type QueryOptions,
  type QueryStatus,
  type Readable,
  type SettingOptions,
  type StorageLike,
  type Writable,
} from "./state.js";

export { BaseRouter, type Route, type RouterOptions, type WindowLike } from "./router.js";
