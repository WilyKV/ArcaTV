// @ts-nocheck -- vendored avataaars SVG library (see avataaars/README-VENDOR.md)
/**
 * React 19 compatibility shim.
 *
 * The upstream avataaars library shared its `OptionContext` through React's
 * *legacy* context API (`childContextTypes` / `getChildContext` /
 * `static contextTypes`), which was **removed in React 19**. We replace it with
 * a modern `React.createContext` so the exact same instance flows from the
 * `<Avatar>`/`<Piece>` providers down to every `<Selector>` consumer.
 */
import * as React from 'react';

import OptionContext from './OptionContext';

export const AvataaarsOptionContext = React.createContext<OptionContext | null>(null);
