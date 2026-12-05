/**
 * Liste explicite des migrations, chargée par l'API au démarrage (Postgres,
 * synchronize désactivé). Import direct plutôt qu'un glob : indépendant du
 * dossier de sortie (src/ en ts-node, dist/ en prod).
 *
 * Toute nouvelle migration doit être ajoutée ici, dans l'ordre chronologique.
 * La CLI (data-source.ts) la trouve, elle, par glob dans src/migrations/.
 */
import { InitialSchema1717100000000 } from '../migrations/1717100000000-InitialSchema';
import { AddIsSimulatedToRobot1717200000000 } from '../migrations/1717200000000-AddIsSimulatedToRobot';
import { AddApiTokenToRobot1733270400000 } from '../migrations/1733270400000-AddApiTokenToRobot';
import { AddTokenVersionToUser1733356800000 } from '../migrations/1733356800000-AddTokenVersionToUser';
import { AddMqttLinkToRobot1733443200000 } from '../migrations/1733443200000-AddMqttLinkToRobot';
import { DropHttpBridgeColumns1733529600000 } from '../migrations/1733529600000-DropHttpBridgeColumns';

export const MIGRATIONS = [
  InitialSchema1717100000000,
  AddIsSimulatedToRobot1717200000000,
  AddApiTokenToRobot1733270400000,
  AddTokenVersionToUser1733356800000,
  AddMqttLinkToRobot1733443200000,
  DropHttpBridgeColumns1733529600000,
];
