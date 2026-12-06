# Nightly encrypted PostgreSQL copy to a DIFFERENT provider (task 6.3; docs/plan/14 §9).
# pg_dump → encrypted with age (only the owner's private key can read it) → rclone upload.
# Client tools only (no database server, no gosu): smaller image, fewer CVEs.
FROM alpine:3.24
# apk upgrade applies Alpine security fixes the base image may not have yet.
RUN apk upgrade --no-cache && apk add --no-cache postgresql17-client age rclone tzdata ca-certificates \
	&& adduser -D -u 10001 backup
COPY --chmod=0755 infra/prod/backup.sh /usr/local/bin/backup.sh
USER backup
WORKDIR /home/backup
ENTRYPOINT ["/usr/local/bin/backup.sh"]
