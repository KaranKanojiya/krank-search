package dev.krank.api;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

@SpringBootApplication
@EnableConfigurationProperties(KrankProperties.class)
public class KrankApiApplication {

    public static void main(String[] args) {
        SpringApplication.run(KrankApiApplication.class, args);
    }
}
