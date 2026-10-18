/* Registers the headless JS task that BleLinkService starts.
 *
 * Imported for its side effect from app/_layout.tsx, so it runs during bundle
 * evaluation. That matters more than it looks: when Android restarts the service
 * after killing us for memory (START_STICKY), the JS bundle is loaded from cold and
 * the task must already be registered by the time the service asks for it. */

import { AppRegistry } from 'react-native';

import { BLE_LINK_TASK } from '../../modules/ble-link';
import { runLink } from './link.ts';

AppRegistry.registerHeadlessTask(BLE_LINK_TASK, () => async () => {
  await runLink();
});
