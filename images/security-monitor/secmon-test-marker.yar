// Test-only rule of the Security Monitor image. It matches one fixed marker string so that the scanner,
// the compiled rules and the image's offline gate can be proven without any malicious sample.
rule secmon_test_marker : test_only
{
    meta:
        description = "Test-only rule of the Security Monitor image; matches a fixed marker string"
        author = "container-image-builds"
        license = "test-only"

    strings:
        $marker = "SECMON_TEST_MARKER_5b1c0e7a9d2f4f3a8c612e4b7a9d0c13" ascii

    condition:
        $marker
}
