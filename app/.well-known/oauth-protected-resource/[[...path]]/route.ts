import {protectedResourceMetadata} from '../../../../server/oauth';
import {discovery} from '../../../../server/oauth-http';
export const dynamic='force-dynamic';
// RFC 9728. Also served at /.well-known/oauth-protected-resource/api/mcp.
export function GET(){return discovery(protectedResourceMetadata())}
