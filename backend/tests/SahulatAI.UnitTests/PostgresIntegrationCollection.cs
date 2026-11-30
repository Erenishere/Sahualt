namespace SahulatAI.UnitTests;

// The notification dispatcher consumes/expires rows database-wide, so fixtures
// sharing this scratch database cannot be isolated through random IDs alone.
[CollectionDefinition("Postgres integration", DisableParallelization = true)]
public sealed class PostgresIntegrationCollection { }
