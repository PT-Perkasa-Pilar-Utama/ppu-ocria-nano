// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

/**
 * bun test preload: fill the model cache once, before any test file runs. A
 * cold-cache download inside a test hook times out. With a warm cache this
 * only reads and checks the files.
 */
import { downloadModels } from "../src/processor/download-models.js";

await downloadModels();
