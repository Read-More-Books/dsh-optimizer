/**
 * Host half of dsh-optimizer.
 *
 * All runtime work happens in the page because the host has no stable handle
 * on chat scroll geometry or DOM rendering. The host half exists so the
 * bundle can be installed and described by the Loader.
 */
export function apply() {}
