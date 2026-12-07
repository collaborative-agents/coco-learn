"""Lightweight dispatcher for the frozen tutor service executable."""

import sys


def main() -> None:
    """Run either the MCP stdio server or the normal tutor HTTP server."""
    if sys.argv[1:] == ["--dependency-smoke-test"]:
        from external_api.dependency_smoke import main as smoke_main
        from proactive_tutor.model_connection_test import create_tls_context

        # Run in the frozen executable too: a source-only test cannot catch a
        # missing certifi bundle in the downloadable application.
        context = create_tls_context()
        if not context.cert_store_stats()["x509_ca"]:
            raise RuntimeError("The model health checker has no trusted HTTPS certificates")
        print("Certificate smoke passed: model health checker loaded trusted roots.")
        smoke_main()
        return

    if sys.argv[1:] == ["--memory-mcp"]:
        # Keep this branch free of tutor imports. Tutor logging uses stdout,
        # which would corrupt the memory server's JSON-RPC stdio transport.
        from memory_mcp.server import main as memory_mcp_main

        memory_mcp_main()
        return

    if sys.argv[1:] == ["--screenshot-question"]:
        from proactive_tutor.screenshot_question import main as answer_question

        answer_question()
        return

    if sys.argv[1:2] == ["--test-model-connection"]:
        from proactive_tutor.model_connection_test import main as test_model_main

        test_model_main(sys.argv[2:])
        return

    import chz
    from proactive_tutor.tutor_server import main as tutor_main

    chz.entrypoint(tutor_main, allow_hyphens=True)


if __name__ == "__main__":
    main()
