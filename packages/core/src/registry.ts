import type { z } from 'zod';
import { commentCommands } from './commands-comments';
import { itemCommands } from './commands-items';
import { loanCommands } from './commands-loans';
import { placeCommands } from './commands-places';
import { scanCommands } from './commands-scans';
import { transferCommands } from './commands-transfers';
import { workspaceCommands } from './commands-workspaces';
import type { Def } from './engine';
import { queries } from './queries';

export const commands = {
  ...workspaceCommands,
  ...placeCommands,
  ...itemCommands,
  ...loanCommands,
  ...transferCommands,
  ...scanCommands,
  ...commentCommands,
};
export { queries };
export type Commands = typeof commands;
export type Queries = typeof queries;
export type CommandName = keyof Commands;
export type QueryName = keyof Queries;
type Any = Commands & Queries;
export type ArgsOf<N extends keyof Any> = z.input<Any[N]['args']>;
export type ResultOf<N extends keyof Any> = ReturnType<Any[N]['run']>;
export type Result = { [N in keyof Any]: ResultOf<N> };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const registry: Record<string, Def<any, unknown>> = { ...commands, ...queries };

/** Fills `:id` parts of a route from the arguments and returns what is left for the query string or body. */
export function requestFor(name: string, args: Record<string, unknown>) {
  const [method, path] = registry[name]!.route.split(' ') as [string, string];
  const rest = { ...args };
  const url = path.replace(/:(\w+)/g, (_, key: string) => {
    const value = rest[key];
    delete rest[key];
    return encodeURIComponent(String(value));
  });
  return { method, url, rest };
}
