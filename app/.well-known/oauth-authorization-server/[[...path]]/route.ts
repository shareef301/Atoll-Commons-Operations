import {authorizationServerMetadata} from '../../../../server/oauth';
import {discovery} from '../../../../server/oauth-http';
export const dynamic='force-dynamic';
// RFC 8414 authorization server metadata.
export function GET(){return discovery(authorizationServerMetadata())}
