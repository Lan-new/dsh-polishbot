/** Host entry of the AI collaboration workbench bundle.
 * The rendering half lives in `./client` (see client.js); the preset declaration
 * and plugin row live in cordis.patch.yml.
 */
export { apply, inject } from './host/index.js'
