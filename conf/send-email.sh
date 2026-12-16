#!/bin/bash

while IFS= read -r email; do
  aws ses send-email \
      --from bpartners.artisans@gmail.com \
      --to "$email" \
      --message file://conf/email-template.json \
      ${1:+--profile "$1"}
done < conf/it-subscribers.txt