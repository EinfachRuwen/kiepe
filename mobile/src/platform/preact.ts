// Geteilter Code aus web/src nutzt preact nur für h(); in der App steckt React dahinter.
import { createElement, type ReactNode } from 'react';
export { createContext } from 'react';
export const h = createElement;
export type ComponentChildren = ReactNode;
