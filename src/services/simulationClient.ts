/**
 * What the app needs from a simulation, whoever runs it. The UI depends on
 * this type only.
 *
 * - SimulationApi: on this device only (guest use, and tests).
 * - SyncedSimulation (./sync): signed in. Changes show at once from a local
 *   preview, are queued in an outbox that survives restarts, and are sent to
 *   the server, whose document is the record.
 */
import type { SimulationApi } from './simulationApi';

/** Every public member of SimulationApi (a class type also carries its private fields). */
export type SimulationClient = { [K in keyof SimulationApi]: SimulationApi[K] };
