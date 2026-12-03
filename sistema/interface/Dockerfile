# Interface da versão Docker: os mesmos arquivos do site (docs/), com a configuração que aponta para o gateway
FROM nginx:1.27-alpine
COPY sistema/interface/nginx.conf /etc/nginx/conf.d/default.conf
COPY docs/ /usr/share/nginx/html/
COPY sistema/interface/config.docker.js /usr/share/nginx/html/config.js
