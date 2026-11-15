#!/bin/sh
# Creates the local S3 buckets (idempotent). Mirrors production:
#   public  bucket — product images, readable without signing (served via CDN in production)
#   private bucket — CNIC/KYC documents and delivery proof photos, signed URLs only
set -eu

ENDPOINT="http://storage:9000"

create_bucket() {
	if aws --endpoint-url "$ENDPOINT" s3api head-bucket --bucket "$1" 2>/dev/null; then
		echo "bucket $1 already exists"
	else
		aws --endpoint-url "$ENDPOINT" s3api create-bucket --bucket "$1"
		echo "bucket $1 created"
	fi
}

create_bucket "$PUBLIC_BUCKET"
create_bucket "$PRIVATE_BUCKET"

# Anyone may READ objects in the public bucket; nobody may list it or write without keys.
cat > /tmp/public-policy.json <<EOF
{
	"Version": "2012-10-17",
	"Statement": [
		{
			"Effect": "Allow",
			"Principal": { "AWS": ["*"] },
			"Action": ["s3:GetObject"],
			"Resource": ["arn:aws:s3:::${PUBLIC_BUCKET}/*"]
		}
	]
}
EOF
aws --endpoint-url "$ENDPOINT" s3api put-bucket-policy --bucket "$PUBLIC_BUCKET" --policy file:///tmp/public-policy.json
echo "public read policy set on $PUBLIC_BUCKET; $PRIVATE_BUCKET stays private"
