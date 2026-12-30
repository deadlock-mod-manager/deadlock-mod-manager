use thiserror::Error;

#[derive(Error, Debug)]
pub enum VpkError {
    #[error("Buffer too small for VPK header: expected at least {expected} bytes, got {actual}")]
    BufferTooSmall { expected: usize, actual: usize },

    #[error("Invalid VPK signature: expected 0x{expected:08x}, got 0x{actual:08x}")]
    InvalidSignature { expected: u32, actual: u32 },

    #[error(
        "Cursor overrun: attempted to read {requested} bytes at position {cursor}, buffer size is {buffer_size}"
    )]
    CursorOverrun {
        cursor: usize,
        requested: usize,
        buffer_size: usize,
    },

    #[error("Invalid null-terminated string: no null terminator found")]
    InvalidString,

    #[error("Invalid entry terminator: expected 0xFFFF, got 0x{actual:04x}")]
    InvalidTerminator { actual: u16 },

    #[error("UTF-8 conversion error: {0}")]
    Utf8(#[from] std::string::FromUtf8Error),

    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("VPK directory is {tree_length} bytes, above the limit of {max_directory_bytes} bytes")]
    DirectoryTooLarge {
        tree_length: u32,
        max_directory_bytes: usize,
    },

    #[error("VPK part {part} is missing")]
    MissingPart { part: String },

    #[error("{file} is cut short: its entries need {needed} bytes of data, it holds {stored}")]
    DataCutShort {
        file: String,
        needed: u64,
        stored: u64,
    },

    #[error("The VPK and its parts add up to more than one VPK can hold")]
    JoinedTooLarge,

    #[error("Validation error: {message}")]
    Validation { message: String },

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, VpkError>;
