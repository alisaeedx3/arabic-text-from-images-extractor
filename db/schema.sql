IF DB_ID('ArabicOCR') IS NULL
    CREATE DATABASE ArabicOCR;
GO
USE ArabicOCR;
GO
IF OBJECT_ID('dbo.Jobs') IS NULL
BEGIN
    CREATE TABLE dbo.Jobs (
        Id          UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
        ClientId    NVARCHAR(64)  NOT NULL,
        Model       NVARCHAR(64)  NOT NULL,
        Effort      NVARCHAR(16)  NOT NULL,
        Status      NVARCHAR(16)  NOT NULL,
        Error       NVARCHAR(MAX) NULL,
        CreatedAt   DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
        FinishedAt  DATETIME2     NULL,
        DurationMs  INT           NULL
    );
    CREATE INDEX IX_Jobs_Client ON dbo.Jobs (ClientId, CreatedAt DESC);
END
GO
IF OBJECT_ID('dbo.JobImages') IS NULL
BEGIN
    CREATE TABLE dbo.JobImages (
        Id            INT IDENTITY(1,1) PRIMARY KEY,
        JobId         UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.Jobs(Id) ON DELETE CASCADE,
        OrderIndex    INT           NOT NULL,
        OriginalName  NVARCHAR(300) NOT NULL,
        StoredName    NVARCHAR(300) NOT NULL,
        ThumbName     NVARCHAR(300) NULL,
        ExtractedText NVARCHAR(MAX) NULL
    );
    CREATE INDEX IX_JobImages_Job ON dbo.JobImages (JobId, OrderIndex);
END
GO
