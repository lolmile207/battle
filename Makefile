.PHONY: deploy test logs status stop

deploy:
	bash scripts/deploy.sh

test:
	npm test

logs:
	bash scripts/docker-compose.sh logs -f --tail=200

status:
	bash scripts/docker-compose.sh ps

stop:
	bash scripts/docker-compose.sh down
