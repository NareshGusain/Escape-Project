package com.imagica.ticket_service.config;

import feign.Target;
import org.springframework.cloud.openfeign.CircuitBreakerNameResolver;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.lang.reflect.Method;

/**
 * One circuit breaker per downstream service, not per Feign method.
 * The default resolver uses Feign.configKey (method signature), which would
 * not match the "show-service" instance in application.yml.
 */
@Configuration
public class FeignResilienceConfig {

    @Bean
    public CircuitBreakerNameResolver circuitBreakerNameResolver() {
        return (String feignClientName, Target<?> target, Method method) -> feignClientName;
    }
}
