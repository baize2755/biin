import {createAgencyOperations} from './agency-operations.mjs';

/**
 * Signed-in organization portals share one source of truth with the internal
 * operations service but expose only the separate organization-filtered views.
 */
export function createAgencySupplierPortal({store,operations = createAgencyOperations({store})}) {
  return {
    read:(actor,kind)=>operations.portalRead(actor,kind),
    command:(actor,input)=>operations.portalCommand(actor,input),
  };
}
