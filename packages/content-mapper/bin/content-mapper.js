#!/usr/bin/env node

// The TypeScript content mapper process. All behaviour lives in TemplateMapper;
// this file exists so package.json has a stable executable path.

import { TemplateMapper } from "../src/mapper.js";

new TemplateMapper().run();
