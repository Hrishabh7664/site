FROM nginx:alpine
COPY unprivileged.conf /etc/nginx/nginx.conf
COPY default.conf /etc/nginx/conf.d/default.conf
COPY security-headers.conf /etc/nginx/security-headers.conf
RUN apk upgrade --no-cache && \
    sed -i 's/listen 80;/listen 8080;\n  include \/etc\/nginx\/security-headers.conf;/;s/web:80;/web:8080;/' /etc/nginx/conf.d/default.conf
USER nginx
EXPOSE 8080
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
