// A guard for a rendered view.
//
// Views use the same requirement shape as routes but treat "no action" as
// "signed in is enough". A locked panel and a redirected route therefore share
// one decision vocabulary.

import { AccessGuard } from "./AccessGuard.js";
import type { ViewRequirement } from "./types.js";

export class ViewGuard extends AccessGuard<ViewRequirement> {}
