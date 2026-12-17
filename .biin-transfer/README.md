# BIIN source-transfer bridge — do not develop here

This temporary branch transports an incremental Git bundle for the authorized BIIN 3.5.2 desktop source and development governance baseline. The source files on this bridge branch remain the old main; it is not the development branch or a product release.

Prerequisite commit: a47d64ba7f4262a3b492a9756975bda0d37683d3
Bundle SHA-256: ecc7e60f41cf651bdf4bdcb2ec45e65509e3bacc9eb0dfed47a879526b3f2f63
Expected imported commit: cf1fa6a4fb43a8165d1724c8cae4e3ea1b85329c
Expected tree: de0a888cd48197139fce150f4f16977e43d5202a
Target ref: refs/heads/chore/biin-dev-foundation

Verify the bundle with sha256sum and git bundle verify from a checkout of the prerequisite. Fetch the bundle's target ref into a temporary local ref, check its SHA and tree, then publish only the candidate branch if authorized. No force push, no production deployment, no modification of main. Do not merge this bridge branch.