import { mount as attach, unmount } from 'svelte';
import Queue from './Queue.svelte';

export function mount(target) {
  const queue = attach(Queue, { target });
  return () => unmount(queue);
}
