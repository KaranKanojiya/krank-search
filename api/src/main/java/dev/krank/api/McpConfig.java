package dev.krank.api;

import org.springframework.ai.tool.ToolCallbackProvider;
import org.springframework.ai.tool.method.MethodToolCallbackProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Exposes {@link SearchTools} over MCP (Streamable HTTP at /mcp, see application.yml). */
@Configuration
public class McpConfig {

    @Bean
    ToolCallbackProvider searchToolProvider(SearchTools tools) {
        return MethodToolCallbackProvider.builder().toolObjects(tools).build();
    }
}
