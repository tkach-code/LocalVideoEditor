# Permit provisional preview and verify reconnected sources before export

A full source identity check reads up to 10 GB, so a quick fingerprint match permits visibly provisional preview while the app verifies the reconnected file against the original full-file digest. Export requires a verified source. If the original digest never completed, the user must explicitly establish a new trusted source and its full digest before exporting. Record the change of trust so a future reopen can distinguish a replacement from a match to the original.
