import { mount } from './svelte.js';
import { prepare } from './driver.js';
export const ready = prepare(mount);
